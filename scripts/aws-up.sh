#!/usr/bin/env bash
set -euo pipefail

export AWS_PROFILE=chat AWS_REGION=ap-south-1
source ~/.config/chat/cloudflare.env

ID=$(aws ec2 describe-instances \
	--filters Name=tag:Name,Values=chat \
	Name=instance-state-name,Values=pending,running,stopping,stopped \
	--query 'Reservations[].Instances[].InstanceId' --output text)

[[ "$ID" =~ ^i-[0-9a-f]+$ ]] || { echo "expected exactly one instance, got: '$ID'" >&2; exit 1; }

if ! OUT=$(aws ec2 start-instances --instance-ids "$ID" 2>&1); then
	case "$OUT" in
		*InsufficientInstanceCapacity*) echo "No capacity for this type" >&2 ;;
		*) echo "$OUT" >&2 ;;
	esac
	exit 1
fi

aws ec2 wait instance-running --instance-ids "$ID"

IP=$(aws ec2 describe-instances --instance-ids "$ID" \
	--query 'Reservations[0].Instances[0].PublicIpAddress' --output text)

CF="https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/dns_records"

for HOST in chat.jeetdev.com api.chat.jeetdev.com; do
	REC=$(curl  -fsS -H "Authorization: Bearer $CF_API_TOKEN" \
		"$CF?type=A&name=$HOST" | jq -er '.result[0].id')

	curl -fsS -X PATCH "$CF/$REC" \
		-H "Authorization: Bearer $CF_API_TOKEN" -H "Content-Type: application/json" \
		--data "{\"content\":\"$IP\",\"ttl\":60,\"proxied\":false}" | jq -e '.success' >/dev/null
done

for i in {1..60}; do
	STATUS=$(aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$ID" \
		--query 'InstanceInformationList[0].PingStatus' --output text)

	[[ "$STATUS" == "Online" ]] && break
	[[ $i == 60 ]] && { echo "SSM agent not online after 60 tries" >&2; exit 1; }

	sleep 5
done

for HOST in chat.jeetdev.com api.chat.jeetdev.com; do
	for i in {1..60}; do
		RES_IP=$(dig +short @1.1.1.1 "$HOST" A || true)

		[[ "$RES_IP" == "$IP" ]] && break
		[[ $i == 60 ]] && { echo "$HOST does not resolve to $IP after 60 tries" >&2; exit 1; }

		sleep 5
	done
done

for i in {1..60}; do
	curl -fsS -o /dev/null --max-time 5 https://chat.jeetdev.com && break
	[[ $i == 60 ]] && { echo "https://chat.jeetdev.com not responding after 60 tries" >&2; exit 1; }

	sleep 5
done
