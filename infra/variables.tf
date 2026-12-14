variable "region" {
  type    = string
  default = "ap-south-1"
}

variable "alert_email" {
  description = "Receives alarm and budget-action emails. Set it in terraform.tfvars (gitignored)."
  type        = string
}

variable "app_host" {
  description = "Frontend hostname."
  type        = string
  default     = "chat.jeetdev.com"
}

variable "api_host" {
  description = "API hostname."
  type        = string
  default     = "api.chat.jeetdev.com"
}

variable "instance_type" {
  type    = string
  default = "t4g.small" # ARM (Graviton): images must be built for linux/arm64
}

variable "budget_name" {
  description = "Existing budget (created in the console) that the stop-instance action attaches to."
  type        = string
  default     = "chat-monthly-10"
}
