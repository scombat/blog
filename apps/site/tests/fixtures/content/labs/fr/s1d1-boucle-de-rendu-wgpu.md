---
title: "s1d1 #2 : une boucle de rendu en wgpu avec un titre volontairement très long pour tester la coupure sur deux lignes"
description: Afficher un triangle, puis tenir 60 images par seconde.
date: 2026-11-28
tags: [rust, gamedev, glsl]
dossier: s1d1
episode: 2
draft: false
---

Il est temps d'afficher quelque chose : un triangle.

## Initialiser le device

```rust title="src/gpu.rs" {3}
pub async fn init(window: &Window) -> Gpu {
    let instance = wgpu::Instance::default();
    let adapter = instance.request_adapter(&Default::default()).await.unwrap();
    Gpu { adapter }
}
```

## Le shader

```glsl title="shaders/triangle.frag"
#version 330 core
uniform float uTime;
in vec2 vUv;
out vec4 fragColor;

void main() {
    float d = length(vUv - 0.5);
    fragColor = vec4(vec3(0.5 + 0.5 * cos(uTime + d * 6.0)), 1.0);
}
```

## La boucle

Une image toutes les 16 ms.
