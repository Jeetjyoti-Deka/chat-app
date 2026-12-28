# Email for alarms. AWS sends a confirmation email first: click the link in it,
# or nothing is delivered.
resource "aws_sns_topic" "alerts" {
  name = "chat-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# Safety net for forgetting `make aws-down` (design doc §11): stop the instance
# when its CPU peak stays under 5% in every 5-minute window for 3 hours. Using
# the peak (Maximum) and not the average means a single page load or deploy
# resets the clock, so it doesn't fire mid-demo.
resource "aws_cloudwatch_metric_alarm" "idle_stop" {
  alarm_name          = "chat-idle-stop"
  alarm_description   = "No real activity for 3 hours: stop the instance."
  namespace           = "AWS/EC2"
  metric_name         = "CPUUtilization"
  dimensions          = { InstanceId = aws_instance.app.id }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 36
  threshold           = 5
  comparison_operator = "LessThanThreshold"

  # While stopped there is no data. That must not count as "idle", or the alarm
  # would sit in ALARM and fire again right after the next start.
  treat_missing_data = "notBreaching"

  alarm_actions = [
    "arn:aws:automate:${var.region}:ec2:stop", # built-in EC2 action, no Lambda needed
    aws_sns_topic.alerts.arn,
  ]
}

# The instance or the hardware under it is unhealthy.
resource "aws_cloudwatch_metric_alarm" "status_check" {
  alarm_name          = "chat-status-check-failed"
  alarm_description   = "EC2 status check failing."
  namespace           = "AWS/EC2"
  metric_name         = "StatusCheckFailed"
  dimensions          = { InstanceId = aws_instance.app.id }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 2
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
