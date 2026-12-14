# Config the deploy script reads from Parameter Store (design doc §6).
#
# The Postgres password is deliberately NOT managed here: anything Terraform
# creates ends up in plain text in the state file. Create it once by hand:
#   aws ssm put-parameter --name /chat/secret/postgres-password --type SecureString \
#     --value "$(openssl rand -hex 32)"

resource "aws_ssm_parameter" "app_host" {
  name  = "/chat/config/app-host"
  type  = "String"
  value = var.app_host
}

resource "aws_ssm_parameter" "api_host" {
  name  = "/chat/config/api-host"
  type  = "String"
  value = var.api_host
}

# The image tag (git SHA) to run. CI writes it after pushing images; the
# deploy-on-boot unit reads it (design doc §11). Terraform only creates it.
resource "aws_ssm_parameter" "image_tag" {
  name        = "/chat/deploy/image-tag"
  description = "Git SHA of the images to run. Written by CI."
  type        = "String"
  value       = "none"

  lifecycle {
    ignore_changes = [value]
  }
}
