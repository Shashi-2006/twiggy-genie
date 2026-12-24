# Architecture

## Diagram

```text
AI assistant (Claude / Cursor / Inspector)
        |  MCP Streamable HTTP, Bearer JWT
        v
+-------------------------------------------------------------+
| Cloudflare Worker (single deploy, no cold sleep)            |
|                                                             |
|  /            Genie web app (chat, tool trace, live cart)   |
|  /api/chat    deterministic NL agent (EN + Hinglish)        |
|  /api/auth/*  signup / login, salted hash + HS256 JWT       |
|  /api/eval/token  fresh user + token for automated tests    |
|  /mcp         JSON-RPC: initialize, tools/list, tools/call  |
|                                                             |
|  callTool() - one implementation shared by MCP and agent    |
|    search_restaurants, get_menu, add_to_cart, view_cart,    |
|    preview_order, place_order, get_order_status             |
|    guardrails inside: allergen, diet, closed, budget,       |
|    injection strip, confirmation snapshot                   |
|                                                             |
|  Dataset bundled gzipped (120 restaurants, 3,000 dishes)    |
+------------------------------+------------------------------+
                               |
                               v
              Durable Object per user (SQLite storage)
              profile, cart, confirmations, orders
              strong consistency, per-user isolation
```

## Data model

- Restaurant (dataset, ids unchanged): id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band.
- Dish (dataset, ids unchanged): id, restaurant_id, name, veg_type (veg/egg/nonveg), jain_friendly, spice_level, allergens[], price, prep_minutes, rating.
- User state (Durable Object): id, profile {diet, allergens, city, budget, address, lat, lng}, auth {email, salt, hash} for signup users, cart {restaurant_id, items[{dish_id, quantity}]}, confirmations {id -> snapshot, total, address, scheduled_for, expires_at, used}, orders[].
- Order: order_id, status (derived from placed_at by the simulator, or scheduled), restaurant, items with unit prices, subtotal, delivery_fee (Rs 30, free at Rs 499+), taxes (5%), total, address, scheduled_for, placed_at.

## Key decisions and trade-offs

- One Cloudflare Worker for web, API, agent and MCP. Free tier, no sleep (unlike free Render), globally reachable till after judging. Dataset is small enough to bundle gzipped (44 KB) and decompress lazily per isolate.
- Durable Objects instead of KV: carts, confirmations and orders need read-your-writes consistency. KV eventual consistency caused stale reads in testing; one DO per user gives strong consistency and isolation for free.
- MCP implemented directly as stateless Streamable HTTP JSON-RPC (initialize, ping, tools/list, tools/call, notifications). No session state to lose, works with the official SDK client and Inspector. Trade-off: no server-initiated SSE stream, which these tools do not need.
- Deterministic agent instead of an LLM. No API key, no cost, no hallucinated dishes or prices, and injected dataset text can never become an instruction. Trade-off: narrower language understanding than an LLM - mitigated with keyword, cuisine, dish, quantity, budget, spice, ETA and Hinglish parsing plus clarifying questions.
- Guardrails live in callTool, so MCP clients and the web agent get identical protection. An external AI assistant cannot talk its way past allergen, diet, budget or confirmation checks.
- Budget policy: warn on add/preview, block place_order until confirm_budget_overrun=true. This keeps a human in the loop without making over-budget ordering impossible.
- Confirmation snapshot: preview stores the exact cart JSON; place_order compares snapshots, so any cart edit after preview invalidates the confirmation. Confirmations expire in 10 minutes and are single-use.
- Order simulator is accelerated (delivered in about 3 minutes) so judges can see the full lifecycle. Scheduled orders stay in scheduled status until their time.
- JWT secret is a Worker secret, never in the repo. Passwords are salted and iterated SHA-256 (1,000 rounds) - adequate for a demo; a production system would use a dedicated password KDF and a real identity provider.
