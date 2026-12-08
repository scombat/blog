# Changelog

## 1.0.0 (2026-12-07)


### Contenus

* **notes:** publish hello-world in French and English ([#26](https://github.com/scombat/blog/issues/26)) ([2951c90](https://github.com/scombat/blog/commit/2951c902ab9e78853de5bb1b4c8b69c3dcdb46b4))


### Features

* add platform foundation ([#2](https://github.com/scombat/blog/issues/2)) ([d231237](https://github.com/scombat/blog/commit/d23123796f9944f8bf84a26d1f50c1f1f1bcb0f6))
* **claude:** add the method review and the session context ([#25](https://github.com/scombat/blog/issues/25)) ([e2644ab](https://github.com/scombat/blog/commit/e2644ab847c91295e1aee68d0d9cd5739c06dfc3))
* **claude:** add the writing skills, commands and hooks ([#24](https://github.com/scombat/blog/issues/24)) ([4e0fbe0](https://github.com/scombat/blog/commit/4e0fbe07ce77131c764e075909914e463ba0903b))
* **glossary:** add the editorial glossary as data with consistency checks ([#14](https://github.com/scombat/blog/issues/14)) ([8f1d875](https://github.com/scombat/blog/commit/8f1d8755e519b5cb32d9531891856646eb257f35))
* **glossary:** document retour d'expérience ([#33](https://github.com/scombat/blog/issues/33)) ([0d77684](https://github.com/scombat/blog/commit/0d7768488b91292cb3c2b56661bb10f4c156ca8b))
* **infra:** deploy the site on Cloudflare Workers with Terraform and a canary ([#8](https://github.com/scombat/blog/issues/8)) ([33b0c67](https://github.com/scombat/blog/commit/33b0c67fb37eab526bdaea05ac44b8b363e756c8))
* **infra:** enable the stevecombat.fr zone ([#13](https://github.com/scombat/blog/issues/13)) ([255bf7c](https://github.com/scombat/blog/commit/255bf7c81d164f8eb8e5e68dae8f39c5144670b9))
* **site:** add content tools (new, check:content, update:content) ([#19](https://github.com/scombat/blog/issues/19)) ([f235625](https://github.com/scombat/blog/commit/f23562598e69d22dcac52004babe7db57e8ece3f))
* **site:** add the Astro site with the validated design ([#4](https://github.com/scombat/blog/issues/4)) ([c9203ba](https://github.com/scombat/blog/commit/c9203ba40fdca1f24abef39ef59011880a9ab46f))
* **site:** add the header roles, home intro, legal notice and licences ([#6](https://github.com/scombat/blog/issues/6)) ([ff36d0c](https://github.com/scombat/blog/commit/ff36d0cbb910953001367d7524b37edac27d84e4))
* **site:** add the LinkedIn and Malt footer links ([#7](https://github.com/scombat/blog/issues/7)) ([78df162](https://github.com/scombat/blog/commit/78df162cda6ba989d9ec62d7f137f289f525bd03))
* **site:** set French no-break spaces in titles and descriptions ([#23](https://github.com/scombat/blog/issues/23)) ([f119bf1](https://github.com/scombat/blog/commit/f119bf1f823cb77fe049fd08b0a364de287b20e8))
* **translate:** add the translation tools and English slugs ([#20](https://github.com/scombat/blog/issues/20)) ([7b341e7](https://github.com/scombat/blog/commit/7b341e751e88862ab8eee94fd826c8fbba80e324))
* **writing:** add spelling, house style and grammar checks ([#21](https://github.com/scombat/blog/issues/21)) ([2585ec2](https://github.com/scombat/blog/commit/2585ec2a9a0969b59c9d77299ffe8addc748c069))


### Bug Fixes

* align the footer social links and document the Access IdP permission ([#11](https://github.com/scombat/blog/issues/11)) ([df19605](https://github.com/scombat/blog/commit/df19605424fbaf7f9e0ad5db4249cf435c883116))
* **ci:** build the fixtures site after the real one ([#35](https://github.com/scombat/blog/issues/35)) ([9292c11](https://github.com/scombat/blog/commit/9292c112948ee97d4fb12923b6ab99275b7fd681))
* **ci:** retry the browser install when a package source is down ([#28](https://github.com/scombat/blog/issues/28)) ([6f105b2](https://github.com/scombat/blog/commit/6f105b240e0a04220f3de8511d911aa4d1d27bb0))
* **deploy:** survive auto-merge and HCP state processing races ([#17](https://github.com/scombat/blog/issues/17)) ([dd4f697](https://github.com/scombat/blog/commit/dd4f697352782bd67cb494c4f1916e8b4d23ddf8))
* **deploy:** wait for the version split to propagate before smoke checks ([#18](https://github.com/scombat/blog/issues/18)) ([11cead5](https://github.com/scombat/blog/commit/11cead5ec62838e0e498a0d8e9ef0427e8eaaefd))
* **deps:** force katex to 0.19.1 for transitive dependencies ([#12](https://github.com/scombat/blog/issues/12)) ([5c65b18](https://github.com/scombat/blog/commit/5c65b180c798457a1527bc703a0150d9b6a1959f))
* **glossary:** stop false positives and flag terraform and MacOS ([#22](https://github.com/scombat/blog/issues/22)) ([5fce459](https://github.com/scombat/blog/commit/5fce459cea4733ccb8ef3a909f76e0684c998395))
* **hooks:** keep the tests away from the index of the commit in progress ([#32](https://github.com/scombat/blog/issues/32)) ([155cf5d](https://github.com/scombat/blog/commit/155cf5ddebdf428c443667b0658ba300e795941c))
* **infra:** let Email Routing manage the apex mail records ([#15](https://github.com/scombat/blog/issues/15)) ([7d2024d](https://github.com/scombat/blog/commit/7d2024d13b9eabc7235af050495d05faf1539b6c))
* **infra:** open stevecombat.fr to the public ([#36](https://github.com/scombat/blog/issues/36)) ([c861dff](https://github.com/scombat/blog/commit/c861dffa5467ebbe62c77909dde7a91bb0bfe199))
* **session:** run the pinned tools and report a checkout behind main ([#30](https://github.com/scombat/blog/issues/30)) ([0b79a2d](https://github.com/scombat/blog/commit/0b79a2d27cb5269d7cef66b54fd8ad9f86fa168e))
* **translate:** accept format/slug names and fail on unknown ones ([#27](https://github.com/scombat/blog/issues/27)) ([35c570a](https://github.com/scombat/blog/commit/35c570a63780c93bed2ff77ab08ee78812c3a4f5))
