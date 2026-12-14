output "instance_id" {
  value = aws_instance.app.id
}

# Changes on every start (no Elastic IP). `make aws-up` reads the current one
# from EC2, not from here.
output "public_ip_at_apply" {
  value = aws_instance.app.public_ip
}

output "ecr_repository_urls" {
  value = { for name, repo in aws_ecr_repository.app : name => repo.repository_url }
}
