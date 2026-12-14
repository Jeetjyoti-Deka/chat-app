# Infrastructure for the first public deploy (docs/phase-5a-deploy-design.md §7).
#
# Usage (credentials come from your SSO profile, never from this code):
#   export AWS_PROFILE=chat
#   cp terraform.tfvars.example terraform.tfvars   # then set your email
#   terraform init
#   terraform plan
#
# The state bucket was created by hand with the CLI: a bucket can't hold the
# state that manages it. It is versioned, private and encrypted.

terraform {
  required_version = ">= 1.10" # for use_lockfile (S3-native state locking)

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  backend "s3" {
    bucket       = "chat-app-tfstate-222240766325"
    key          = "chat/terraform.tfstate"
    region       = "ap-south-1"
    use_lockfile = true # a .tflock object next to the state; no DynamoDB table needed
  }
}

provider "aws" {
  region = var.region

  # Added to every resource that supports tags, so the console and the bill
  # can be filtered by project.
  default_tags {
    tags = {
      Project   = "chat-app"
      ManagedBy = "terraform"
    }
  }
}
