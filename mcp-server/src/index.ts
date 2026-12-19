import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import mountainsData from "../../data/mountains.json";
import closingDatesData from "../../data/closing-dates.json";
import { getSeason, LEGACY_SEASON_LABEL } from "../../src/lib/season";
import {
  getMountainStatus,
  type MountainStatus,
} from "../../src/lib/status";
import type { Mountain, MountainSeed } from "../../src/lib/types";

const mountains = mountainsData as MountainSeed[];
const seasonRecords = closingDatesData as Mountain[];
const seasonStatusSchema = z.enum([
  "open",
  "opening-soon",
  "unknown",
  "closed",
]);
const seasonSchema = z.string().regex(/^\d{4}-\d{2}$/, "Use a season like 2026-27");

function getSeasonRecord(mountainId: string, season: string): Mountain | undefined {
  return seasonRecords.find(
    (record) =>
      record.id === mountainId &&
      (record.season ?? LEGACY_SEASON_LABEL) === season
  );
}

function makeStatusMountain(seed: MountainSeed, record: Mountain | undefined, season: string): Mountain {
  return {
    id: seed.id,
    name: seed.name,
    region: seed.region,
    state: seed.state,
    season,
    openingDate: record?.openingDate ?? null,
    openingDateSource: record?.openingDateSource,
    openingDateConfidence: record?.openingDateConfidence,
    openingDateReasoning: record?.openingDateReasoning,
    closingDate: record?.closingDate ?? null,
    closingDateSource: record?.closingDateSource ?? "",
    closingDateConfidence: record?.closingDateConfidence ?? "low",
    closingDateReasoning: record?.closingDateReasoning,
    lastUpdated: record?.lastUpdated ?? "",
    websiteUrl: seed.websiteUrl,
    lat: seed.lat,
    lon: seed.lon,
    stats: seed.stats,
  };
}

function getStatus(
  seed: MountainSeed,
  record: Mountain | undefined,
  season: string,
  asOfDate: Date
): MountainStatus {
  return getMountainStatus(makeStatusMountain(seed, record, season), asOfDate);
}

function getDateFilterDate(asOfDate: string | undefined): Date {
  return asOfDate ? new Date(`${asOfDate}T00:00:00.000Z`) : new Date();
}

function createServer() {
  const server = new McpServer({
    name: "indy-nav",
    version: "1.0.0",
  });

  server.registerTool(
    "list_mountains",
    {
      description:
        "List Indy Pass resorts with season dates and their open/closed status. Filter by text, region, state, or status; results are paginated.",
      inputSchema: z.object({
        query: z.string().optional().describe("Text to match against resort name, region, or state"),
        region: z.string().optional().describe("Exact region name, such as West or Europe"),
        state: z.string().optional().describe("Exact state, province, or country name/code"),
        season: seasonSchema.optional().describe("Season label, such as 2026-27; defaults to the current season"),
        status: seasonStatusSchema.optional().describe("Only include resorts with this status"),
        asOfDate: z.iso.date().optional().describe("Calculate status on this date; defaults to today"),
        limit: z.number().int().min(1).max(250).default(100).describe("Maximum results to return"),
        offset: z.number().int().min(0).default(0).describe("Number of matching resorts to skip"),
      }),
    },
    async ({ query, region, state, season, status, asOfDate, limit, offset }) => {
      const selectedSeason = season ?? getSeason().label;
      const date = getDateFilterDate(asOfDate);
      const normalizedQuery = query?.trim().toLocaleLowerCase();
      const normalizedRegion = region?.trim().toLocaleLowerCase();
      const normalizedState = state?.trim().toLocaleLowerCase();

      const matching = mountains
        .map((seed) => {
          const record = getSeasonRecord(seed.id, selectedSeason);
          return {
            seed,
            record,
            status: getStatus(seed, record, selectedSeason, date),
          };
        })
        .filter(({ seed, status: mountainStatus }) => {
          const matchesQuery =
            !normalizedQuery ||
            `${seed.name} ${seed.region} ${seed.state}`.toLocaleLowerCase().includes(normalizedQuery);
          const matchesRegion =
            !normalizedRegion || seed.region.toLocaleLowerCase() === normalizedRegion;
          const matchesState =
            !normalizedState || seed.state.toLocaleLowerCase() === normalizedState;
          const matchesStatus = !status || mountainStatus === status;
          return matchesQuery && matchesRegion && matchesState && matchesStatus;
        })
        .sort((a, b) => a.seed.name.localeCompare(b.seed.name));

      const results = matching.slice(offset, offset + limit).map(({ seed, record, status: mountainStatus }) => ({
        id: seed.id,
        name: seed.name,
        region: seed.region,
        state: seed.state,
        season: selectedSeason,
        status: mountainStatus,
        openingDate: record?.openingDate ?? null,
        openingDateConfidence: record?.openingDateConfidence ?? null,
        closingDate: record?.closingDate ?? null,
        closingDateConfidence: record?.closingDateConfidence ?? null,
        websiteUrl: seed.websiteUrl,
      }));

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                season: selectedSeason,
                asOfDate: asOfDate ?? date.toISOString().slice(0, 10),
                total: matching.length,
                offset,
                limit,
                nextOffset: offset + results.length < matching.length ? offset + results.length : null,
                mountains: results,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    "get_mountain_details",
    {
      description:
        "Get the season dates, confidence, sources, current status, website, location, and terrain statistics for one resort. Use the resort ID returned by list_mountains.",
      inputSchema: z.object({
        mountainId: z.string().min(1).describe("Resort ID, for example 49-degrees-north"),
        season: seasonSchema.optional().describe("Season label, such as 2026-27; defaults to the current season"),
        asOfDate: z.iso.date().optional().describe("Calculate status on this date; defaults to today"),
      }),
    },
    async ({ mountainId, season, asOfDate }) => {
      const seed = mountains.find((mountain) => mountain.id === mountainId);
      if (!seed) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: `No resort found with ID "${mountainId}".` }],
        };
      }

      const selectedSeason = season ?? getSeason().label;
      const record = getSeasonRecord(seed.id, selectedSeason);
      const date = getDateFilterDate(asOfDate);

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                id: seed.id,
                name: seed.name,
                region: seed.region,
                state: seed.state,
                season: selectedSeason,
                status: getStatus(seed, record, selectedSeason, date),
                openingDate: record?.openingDate ?? null,
                openingDateSource: record?.openingDateSource ?? null,
                openingDateConfidence: record?.openingDateConfidence ?? null,
                openingDateReasoning: record?.openingDateReasoning ?? null,
                closingDate: record?.closingDate ?? null,
                closingDateSource: record?.closingDateSource ?? null,
                closingDateConfidence: record?.closingDateConfidence ?? null,
                closingDateReasoning: record?.closingDateReasoning ?? null,
                lastUpdated: record?.lastUpdated ?? null,
                websiteUrl: seed.websiteUrl,
                latitude: seed.lat,
                longitude: seed.lon,
                terrain: {
                  isNordic: seed.isNordic,
                  isAlpineXc: seed.isAlpineXc,
                  isXcOnly: seed.isXcOnly,
                  isAllied: seed.isAllied,
                },
                stats: seed.stats ?? null,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  return server;
}

const handler = createMcpHandler(createServer, { route: "/mcp" });

export default {
  fetch(request, env, ctx) {
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler;
