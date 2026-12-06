#!/usr/bin/env bash
# Formats, initializes (without backend) and validates every Terraform root.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
terraform fmt -check -recursive infra/terraform
for root in infra/terraform/prod infra/terraform/preview; do
  echo "== $root"
  terraform -chdir="$root" init -backend=false -input=false >/dev/null
  terraform -chdir="$root" validate
done
