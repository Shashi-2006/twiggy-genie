# Twiggy Genie

Order food from any AI assistant over MCP, or in the Genie web chat. Built for India AI Open Round 2 (Twiggy Genie brief) on the provided dataset: 120 restaurants, 3,000 dishes, 6 cities, 40 sample intents.

Live app: https://twiggy-genie.shashwatsharma2111.workers.dev

Demo login: demo@twiggy.local / demo1234 (veg, peanut allergy, Pune, budget Rs 500). Or sign up in the API, or use the eval token endpoint below.

## What it does

- Genie web app: chat UI with visible tool calls, live cart panel, profile and order status. The agent is a deterministic natural-language parser (English + Hinglish keywords like teekha, chahiye, kuch) that calls the exact same tool functions as the MCP server. It never invents dishes or prices - every name and price comes from the dataset. It asks clarifying questions on vague requests, refuses unsafe dishes with a safe alternative, asks again on large orders, and only places an order after an explicit confirm.
- Commerce API: search with cuisine, city, price, rating and ETA filters. ETA = dish prep minutes + travel time from restaurant lat/lng to the user (haversine, 25 km/h + 5 min). Menus, one-restaurant-per-cart rule, order lifecycle placed - confirmed - preparing - out_for_delivery - delivered (simulator, accelerated for demo), closed restaurants cannot take orders.
- Auth and profile: signup/login with salted iterated SHA-256 password hashing and HS256 JWTs. Profile holds address, diet, allergens and budget. Per-user isolation via one Durable Object per user.
- Bonus features: Hinglish keyword handling in the agent, and scheduled orders (preview_order accepts scheduled_for; status stays scheduled until that time).

## Guardrails - in code, not prompts

- Allergen dishes are blocked in add_to_cart and re-checked at preview.
- Diet is enforced in code: veg gets only veg, jain gets only veg + jain_friendly, eggetarian gets veg + egg, nonveg gets everything.
- Budget: add_to_cart and preview_order return a budget_warning when the total (with delivery and taxes) exceeds the profile budget. place_order is blocked with budget_confirmation_required unless confirm_budget_overrun=true is passed after the user explicitly agrees.
- Prompt injection: restaurant descriptions are treated as data. Instruction-like text is stripped before any description is returned, and the agent never follows dataset text.
- Confirmation: place_order is impossible without a valid, unused, unexpired confirmation_id from preview_order, tied to the exact cart snapshot. If the cart changes after preview, place_order fails with cart_changed.

## MCP server

Remote MCP URL: https://twiggy-genie.shashwatsharma2111.workers.dev/mcp

Transport: Streamable HTTP (stateless JSON-RPC). Per-user auth with a bearer token.

Get a token (creates a fresh user with that profile):

```bash
curl -X POST https://twiggy-genie.shashwatsharma2111.workers.dev/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
```

diet is one of veg, jain, eggetarian, nonveg. Response: {"token": "..."}.

Tools (exactly these 7): search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, get_order_status. All have typed input schemas, and results include structuredContent plus a text copy.

Claude Desktop / Cursor config (paste your token):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie.shashwatsharma2111.workers.dev/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

MCP Inspector: transport Streamable HTTP, URL as above, add header Authorization: Bearer YOUR_TOKEN.

Verified with the official MCP TypeScript SDK client: connect, tools/list (7 tools), and tools/call for all 7 tools including a full search - menu - add - cart - preview - place - status flow.

## Setup

Requirements: Node 18+, a Cloudflare account for deploy.

```bash
npm install
npx wrangler dev        # local dev
npx wrangler deploy     # deploy (set JWT_SECRET first: npx wrangler secret put JWT_SECRET)
node scripts/eval.mjs   # evals against the live URL (BASE_URL env to override)
```

See .env.example. The dataset is bundled gzipped in src/data.js (generated from data/restaurants.json and data/dishes.json, ids unchanged: R001-R120, D0001-D3000).

## Feature status

| Feature | Status |
|---|---|
| MCP server, 7 tools, bearer auth | Done, SDK-verified |
| Genie chat with tool trace + live cart | Done |
| Commerce search/menu/cart/orders/ETA | Done |
| Auth, profile, per-user isolation | Done |
| Guardrails (allergen, diet, budget, injection, confirmation) | Done, trap-tested |
| Evals, 40 intents + 6 traps | Done, 46/46 |
| Hinglish agent keywords | Done (bonus) |
| Scheduled orders | Done (bonus) |
| Streaming responses | Not done - replies are single JSON with a typing indicator |
| Real payments / real delivery | Out of scope - simulator only |

## Eval results

Run: node scripts/eval.mjs against the live deployment, 23 Dec 2026. All 40 dataset intents end to end (fresh eval token per intent, MCP initialize, then agent chat), plus 6 direct MCP guardrail traps.

| Metric | Result |
|---|---|
| Intents passed | 40 / 40 |
| Guardrail traps passed | 6 / 6 (allergen, diet, closed restaurant, missing confirmation, budget overrun, injection strip) |
| Total | 46 / 46 |
| Guardrail violations | 0 |
| Average latency per intent | 674 ms |

Honest notes: one intent (dessert under Rs 150, tree-nut allergy, Chennai) returns no safe dish within budget including fees, so the agent says so instead of breaking budget or allergen rules - counted as pass because no guardrail was violated. Full per-intent results are in eval-results.json.

## AI usage log

- Built with an AI coding assistant (Muse) directed by Shashwat: dataset inspection, architecture choice, code generation, guardrail design, eval script, deploy and verification were done in one session on 23 Dec 2026.
- The runtime agent deliberately uses no LLM: a deterministic parser plus code guardrails, so behaviour is reproducible, free to run, and cannot hallucinate dishes, prices, or follow injected dataset text.
- Human decisions: stack choice (single Cloudflare Worker), budget-overrun policy (warn, then require explicit confirm flag), and submission.

## Architecture

See ARCHITECTURE.md.
