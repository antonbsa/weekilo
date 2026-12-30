import { afterEach, describe, expect, it, vi } from "vitest"

import { canShareFile, shareFile } from "@/lib/share-file"

const file = new File(["{}"], "weekilo-export.json", {
  type: "application/json",
})

afterEach(() => vi.unstubAllGlobals())

describe("canShareFile", () => {
  it("is false in a browser without file sharing", () => {
    vi.stubGlobal("navigator", {})

    expect(canShareFile("a.csv", "text/csv")).toBe(false)
  })

  it("asks the browser about a file of that name and type", () => {
    vi.stubGlobal("navigator", {
      canShare: ({ files: [asked] }: { files: File[] }) =>
        asked?.name === "a.csv" && asked.type === "text/csv",
    })

    expect(canShareFile("a.csv", "text/csv")).toBe(true)
    expect(canShareFile("a.json", "application/json")).toBe(false)
  })
})

describe("shareFile", () => {
  it("shares only the file", async () => {
    const share = vi.fn().mockResolvedValue(undefined)

    vi.stubGlobal("navigator", { share })

    expect(await shareFile(file)).toBe("closed")
    expect(share).toHaveBeenCalledWith({ files: [file] })
  })

  it.each([
    ["AbortError", "closed"],
    ["NotAllowedError", "blocked"],
    ["DataError", "failed"],
  ])("turns %s into %s", async (name, result) => {
    vi.stubGlobal("navigator", {
      share: () => Promise.reject(new DOMException("", name)),
    })

    expect(await shareFile(file)).toBe(result)
  })
})
