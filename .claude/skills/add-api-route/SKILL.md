---
name: add-api-route
description: Add a v1 route to the Cloudflare Workers API (services/api-worker) and its typed Business or Portfolio frontend handler. Use when creating an endpoint that a frontend app will fetch.
---

# add-api-route

## Description
Add a v1 route to the Cloudflare Workers API (services/api-worker) and its typed Business or Portfolio frontend handler. Use when creating an endpoint that a frontend app will fetch.

## Usage
When the user asks to create an API endpoint, invoke this skill with the route path, handler function, and any required parameters. The skill will:
1. Create/update the route in `services/api-worker`
2. Generate the typed handler in the appropriate frontend location
3. Update any necessary configuration files

## Example
User: "Add a GET /api/portfolio endpoint"
Skill: Creates the route in `services/api-worker` and updates the frontend handler in `frontends/portfolio-svelte/src/lib/api.ts`