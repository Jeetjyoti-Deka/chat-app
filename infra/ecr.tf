# One repository per image. CI pushes tags = git SHAs (design doc §5).
locals {
  repositories = toset(["chat-server", "chat-web", "chat-migrate", "chat-deploy"])
}

resource "aws_ecr_repository" "app" {
  for_each = local.repositories
  name     = each.key

  # A SHA tag can never be overwritten, so a tag always means the same image.
  image_tag_mutability = "IMMUTABLE"

  # Basic scanning for known CVEs on every push (free).
  image_scanning_configuration {
    scan_on_push = true
  }
}

# Storage is billed per GB: keep only the 10 newest images per repository.
resource "aws_ecr_lifecycle_policy" "keep_last_10" {
  for_each   = aws_ecr_repository.app
  repository = each.value.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the 10 newest images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 10
      }
      action = { type = "expire" }
    }]
  })
}
