import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { RunEvent } from "@/lib/core/types";
import { SAMPLES } from "@/lib/samples";

describe("recorded sample replays", () => {
  for (const sample of SAMPLES) {
    it(`has a complete, valid replay for ${sample.id}`, () => {
      const file = path.join(process.cwd(), "public", "replays", `${sample.id}.json`);
      const events = JSON.parse(readFileSync(file, "utf8")) as RunEvent[];

      expect(events.length).toBeGreaterThan(10);
      expect(events[0]?.type).toBe("run_start");

      const done = events.at(-1);
      expect(done?.type).toBe("run_done");
      if (done?.type === "run_done") {
        expect(done.partial).toBe(false);
        expect(done.llmCalls).toBeGreaterThan(0);
      }

      const artifacts = new Map<string, unknown>();
      for (const event of events) {
        if (event.type === "artifact") artifacts.set(event.key, event.data);
      }

      const validation = artifacts.get("validation") as { ok: boolean } | undefined;
      expect(validation?.ok).toBe(true);

      const exports = artifacts.get("exports") as { name: string }[] | undefined;
      expect(exports).toHaveLength(4);
    });
  }
});
