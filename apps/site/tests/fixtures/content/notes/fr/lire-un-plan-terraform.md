---
title: Lire un plan Terraform sans se faire piéger
description: Les trois symboles à ne jamais survoler dans un plan.
date: 2025-11-24
tags: [terraform, outillage]
draft: false
---

Un `-/+` signifie une destruction suivie d'une recréation : la ressource change d'identifiant.

```hcl title="infra/terraform/prod/main.tf" {2}
resource "cloudflare_workers_script" "site" {
  account_id = var.account_id
  name       = "blog"
}
```
