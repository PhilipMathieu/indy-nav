# Indy Nav MCP server

This Cloudflare Worker exposes Indy Nav's published resort and season-date data
as a public, read-only MCP server over Streamable HTTP at `/mcp`.

## Tools

- `list_mountains` searches and filters resorts by name, region, state, season,
  and status. Results are sorted by name and paginated (100 per page by
  default, up to 250).
- `get_mountain_details` returns one resort's season dates, confidence,
  reasoning, source URLs, status, website, and terrain statistics. Pass the
  resort ID returned by `list_mountains`.

Both tools default to the current season and today's date. A resort with no
date record for the requested season is still returned with null dates and an
`unknown` status. The server reads `data/mountains.json` and
`data/closing-dates.json` from the repository at build/deploy time; it does not
fetch live data or modify the files.

## Run locally

From this directory:

```sh
npm install
npm run dev
```

Wrangler prints the local address. Connect an MCP client to
`http://localhost:8787/mcp` (or the port shown by Wrangler).

## Deploy

Authenticate Wrangler with a Cloudflare account, then run:

```sh
npm run deploy
```

The Worker is deployed to a `workers.dev` URL. Its MCP endpoint is
`https://<worker-name>.<account-subdomain>.workers.dev/mcp`. For example, to
connect Claude Code:

```sh
claude mcp add --transport http indy-nav https://<worker-url>/mcp
```

This server intentionally has no authentication because it exposes only
publicly available resort data. Do not add private data or write tools without
adding authentication and authorization.
