---
title: "s1d1 #1 : une fenêtre et une boucle d'événements"
description: Ouvrir une fenêtre avec winit et brancher la boucle d'événements.
date: 2026-10-22
tags: [rust, gamedev]
dossier: s1d1
episode: 1
draft: false
---

On commence par une fenêtre vide et une boucle qui réagit aux événements.

```rust title="src/main.rs"
use winit::event_loop::EventLoop;

fn main() {
    let event_loop = EventLoop::new().expect("event loop");
    event_loop.run_app(&mut App::default()).expect("run");
}
```
