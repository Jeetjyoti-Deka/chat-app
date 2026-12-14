# The instance's identity. The box gets short-lived credentials for this role
# from the metadata service, so no AWS keys are ever stored on it.

data "aws_iam_policy_document" "ec2_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "instance" {
  name               = "chat-instance"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json
}

# Session Manager (shell without SSH) and Run Command (deploys from CI).
# Note: this AWS policy also allows ssm:GetParameter(s) on every parameter.
# That is acceptable here because this account holds only this project's.
resource "aws_iam_role_policy_attachment" "ssm_core" {
  role       = aws_iam_role.instance.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

# Pull images from ECR.
resource "aws_iam_role_policy_attachment" "ecr_read" {
  role       = aws_iam_role.instance.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryReadOnly"
}

# Read this project's config and secrets in one call (GetParametersByPath).
# SecureString values use the AWS-managed aws/ssm KMS key, whose key policy
# already lets callers in this account decrypt through SSM.
data "aws_iam_policy_document" "params" {
  statement {
    actions   = ["ssm:GetParameter", "ssm:GetParameters", "ssm:GetParametersByPath"]
    resources = ["arn:aws:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter/chat/*"]
  }
}

resource "aws_iam_role_policy" "params" {
  name   = "read-chat-parameters"
  role   = aws_iam_role.instance.id
  policy = data.aws_iam_policy_document.params.json
}

resource "aws_iam_instance_profile" "instance" {
  name = "chat-instance"
  role = aws_iam_role.instance.name
}

data "aws_caller_identity" "current" {}
