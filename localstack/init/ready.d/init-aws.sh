#!/usr/bin/env bash
# Executado pelo LocalStack quando fica pronto (ready.d). Cria a fila sdd-run-requests e a DLQ.
# VisibilityTimeout de 60 s: maior que o timeout HTTP do worker (10 s) com folga, para a mensagem
# nao reaparecer enquanto o worker ainda a processa (licao do Projeto 3).
set -euo pipefail

echo "Criando filas SQS do SDD..."

dlq_url=$(awslocal sqs create-queue --queue-name sdd-run-requests-dlq --query QueueUrl --output text)
dlq_arn=$(awslocal sqs get-queue-attributes --queue-url "$dlq_url" --attribute-names QueueArn --query Attributes.QueueArn --output text)

awslocal sqs create-queue --queue-name sdd-run-requests --attributes "{
  \"VisibilityTimeout\": \"60\",
  \"RedrivePolicy\": \"{\\\"deadLetterTargetArn\\\":\\\"${dlq_arn}\\\",\\\"maxReceiveCount\\\":\\\"3\\\"}\"
}" >/dev/null

echo "Filas prontas: sdd-run-requests (DLQ sdd-run-requests-dlq, maxReceiveCount 3)."
