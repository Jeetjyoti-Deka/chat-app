# Last-resort spending stop (design doc §10): when actual spend reaches 100% of
# the $10 budget, AWS Budgets stops the instance itself.
#
# Budget data refreshes only a few times a day, so this lags behind real spend.
# Once it has fired it stays "executed" for the rest of the month: if you start
# the instance again, it won't stop it a second time.

data "aws_iam_policy_document" "budgets_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["budgets.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "budget_action" {
  name               = "chat-budget-action"
  assume_role_policy = data.aws_iam_policy_document.budgets_assume.json
}

# AWS's policy for budget actions that stop EC2/RDS instances through SSM.
resource "aws_iam_role_policy_attachment" "budget_action" {
  role       = aws_iam_role.budget_action.name
  policy_arn = "arn:aws:iam::aws:policy/AWSBudgetsActions_RolePolicyForResourceAdministrationWithSSM"
}

resource "aws_budgets_budget_action" "stop_instance" {
  budget_name        = var.budget_name # created in the console, not managed here
  action_type        = "RUN_SSM_DOCUMENTS"
  approval_model     = "AUTOMATIC"
  notification_type  = "ACTUAL"
  execution_role_arn = aws_iam_role.budget_action.arn

  action_threshold {
    action_threshold_type  = "PERCENTAGE"
    action_threshold_value = 100
  }

  definition {
    ssm_action_definition {
      action_sub_type = "STOP_EC2_INSTANCES"
      region          = var.region
      instance_ids    = [aws_instance.app.id]
    }
  }

  subscriber {
    subscription_type = "EMAIL"
    address           = var.alert_email
  }
}
