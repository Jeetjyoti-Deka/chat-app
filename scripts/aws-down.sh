#!/usr/bin/env bash
set -euo pipefail

export AWS_PROFILE=chat AWS_REGION=ap-south-1

ID=$(aws ec2 describe-instances \
  --filters Name=tag:Name,Values=chat \
            Name=instance-state-name,Values=pending,running,stopping,stopped \
  --query 'Reservations[].Instances[].InstanceId' --output text)

[[ "$ID" =~ ^i-[0-9a-f]+$ ]] || { echo "expected exactly one instance, got: '$ID'" >&2; exit 1; }

aws ec2 stop-instances --instance-ids "$ID"
aws ec2 wait instance-stopped --instance-ids "$ID"
