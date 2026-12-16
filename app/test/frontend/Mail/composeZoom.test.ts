import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("масштаб окна письма", () => {
  let source = readFileSync(resolve(__dirname, "../../../frontend/Mail/Composer/MailComposer.svelte"), "utf8");

  it.each(["editor", "compose-quote"])("применяется к блоку .%s", className => {
    let tag = source.match(new RegExp(`<vbox class="${className}"[^>]*>`))?.[0];
    expect(tag).toContain("style:zoom={editorZoom / 100}");
  });
});
