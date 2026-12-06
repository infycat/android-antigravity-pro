# Screenshot asset optimization (2026-12-06)

The four public preview PNGs were re-encoded with Pillow PNG optimization. Decoded RGB mode, dimensions and pixel bytes are identical to the pre-change files. Filenames and Markdown links are unchanged. No images were sent to an external service.

| File | Before | After | Saved | New SHA-256 | Decoded pixel SHA-256 |
|---|---:|---:|---:|---|---|
| `accounts-failover-e00a36a5-redacted.png` | 1,310,278 B | 984,401 B | 325,877 B (24.9%) | `be47d902834c59e71cb49bff83256ed68d3949075989c913811e4cedc0ddec28` | `6a6251339aafc4180d5fb370fd703170843efc37b9700bbee8e852d0db092318` |
| `accounts-redacted.png` | 1,261,613 B | 939,546 B | 322,067 B (25.5%) | `6d9961b1b2a1ae8377c35709d960109a18b6089920f192e13013afc9924f237e` | `1703b14d4ab08d4716111807a4105e75a29ea09d436610c3469107ccb8c6c4f6` |
| `appearance-redacted.png` | 1,121,808 B | 791,079 B | 330,729 B (29.5%) | `300eb220f8d1b8ed4f9893b8f1570829a50bc701f9c16d0186b8c5f6fbe249a6` | `0f76e8e970f0f143355394bb5dd9e70a1b97213a8c5701ca148a933ecc38d04b` |
| `system-prompts-redacted.png` | 1,221,050 B | 893,666 B | 327,384 B (26.8%) | `e52cc990790b9c3567a38abcc6b5886f138fc5c68e7360bbc0dbeac9f0221cb2` | `7a177f07f62ed2baa42526f072a2f8cd2b0888f4ebb8b3bb214b5706cc972ad0` |

**Total:** 4,914,749 B → 3,608,692 B; saved 1,306,057 B (26.6%).

Decoded-pixel hashes are SHA-256 over each image's RGB pixel bytes (without metadata or PNG compression). They were recomputed against the Git parent revision and match byte-for-byte after decoding.
