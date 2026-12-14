# The default VPC is enough for one box: public subnets in every AZ, an internet
# gateway, no NAT gateway (which would cost about $32 a month).
data "aws_vpc" "default" {
  default = true
}

resource "aws_security_group" "web" {
  name        = "chat-web"
  description = "HTTP and HTTPS in. No SSH: shell access is through SSM Session Manager."
  vpc_id      = data.aws_vpc.default.id
}

# Port 80: Let's Encrypt HTTP-01 challenge and Caddy's redirect to HTTPS.
resource "aws_vpc_security_group_ingress_rule" "http" {
  security_group_id = aws_security_group.web.id
  description       = "HTTP"
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_ingress_rule" "https" {
  security_group_id = aws_security_group.web.id
  description       = "HTTPS"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_ingress_rule" "http3" {
  security_group_id = aws_security_group.web.id
  description       = "HTTP/3 (QUIC)"
  ip_protocol       = "udp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
}

# Outbound: image pulls from ECR, packages, Let's Encrypt, and the SSM agent
# talking to the SSM service (that is how Session Manager works without port 22).
resource "aws_vpc_security_group_egress_rule" "all" {
  security_group_id = aws_security_group.web.id
  description       = "All outbound"
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}
