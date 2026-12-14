# Latest Amazon Linux 2023 for ARM, from AWS's public parameter. ignore_changes
# below stops a new AMI release from replacing the instance (and its disk).
data "aws_ssm_parameter" "al2023_arm64" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64"
}

resource "aws_instance" "app" {
  ami                    = data.aws_ssm_parameter.al2023_arm64.insecure_value # an AMI ID, not a secret
  instance_type          = var.instance_type
  iam_instance_profile   = aws_iam_instance_profile.instance.name
  vpc_security_group_ids = [aws_security_group.web.id]

  # A new public IP on every start, billed only while running. No Elastic IP:
  # `make aws-up` points DNS at the new address (design doc §3, §11).
  associate_public_ip_address = true

  # `terraform destroy` or a console click can't delete the box (and the
  # database on its disk) until this is switched off on purpose.
  disable_api_termination = true

  # T instances default to "unlimited", which bills extra if the CPU stays above
  # its baseline. "standard" slows the box down instead of charging more.
  credit_specification {
    cpu_credits = "standard"
  }

  # IMDSv2 only, and a hop limit of 1: requests from inside a container take a
  # second network hop, so containers can't read the instance role's credentials.
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  # OS, images and Postgres data. Snapshotted daily by DLM through the
  # Backup tag (backup.tf).
  root_block_device {
    volume_type           = "gp3"
    volume_size           = 20
    encrypted             = true
    delete_on_termination = true # if the instance is ever deleted, don't leave a volume billing on its own
    tags = {
      Name   = "chat-root"
      Backup = "daily"
    }
  }

  # Runs once, on first boot.
  user_data = file("${path.module}/user-data.sh")

  tags = {
    Name = "chat"
  }

  lifecycle {
    # ami: a new AMI release must not replace the box (and its disk).
    # associate_public_ip_address: a stopped instance has no public IP, so AWS
    # reports false while the code says true, and that forces a replacement.
    ignore_changes = [ami, user_data, associate_public_ip_address]
  }
}
