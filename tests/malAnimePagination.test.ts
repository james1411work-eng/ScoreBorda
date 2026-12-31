import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET } from "@/app/api/mal/anime/route"
import { clientGetAllAnime } from "@/mal/frontend/anime.call"
import type { AnimeSearchResponse, Page } from "@/mal"

const { readAccessToken, getUserAnimeList } = vi.hoisted(() => ({
  readAccessToken: vi.fn(),
  getUserAnimeList: vi.fn(),
}))

vi.mock("@/mal/backend", () => ({
  readAccessToken,
  getUserAnimeList,
}))

const entry = (id: number): AnimeSearchResponse => ({
  node: { id, title: `anime ${id}` },
})

const page = (ids: number[], next = ""): Page<AnimeSearchResponse> => ({
  data: ids.map(entry),
  paging: { previous: "", next },
})

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })

describe("GET /api/mal/anime offset", () => {
  beforeEach(() => {
    readAccessToken.mockReset()
    getUserAnimeList.mockReset()
    readAccessToken.mockResolvedValue("token")
    getUserAnimeList.mockResolvedValue(page([]))
  })

  it("forwards the offset query parameter to MAL", async () => {
    const req = new NextRequest(
      "http://localhost/api/mal/anime?offset=1000&limit=1000"
    )

    await GET(req)

    expect(getUserAnimeList).toHaveBeenCalledWith(
      "token",
      expect.objectContaining({ offset: 1000, limit: 1000 })
    )
  })

  it("keeps the legacy page parameter as an offset alias", async () => {
    const req = new NextRequest(
      "http://localhost/api/mal/anime?page=2000&limit=1000"
    )

    await GET(req)

    expect(getUserAnimeList).toHaveBeenCalledWith(
      "token",
      expect.objectContaining({ offset: 2000, limit: 1000 })
    )
  })
})

describe("clientGetAllAnime", () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it("advances offset until paging.next is absent", async () => {
    const requested: URL[] = []
    const pages = new Map<number, Page<AnimeSearchResponse>>([
      [0, page([1], "http://localhost/api/mal/anime?offset=1000")],
      [1000, page([2], "http://localhost/api/mal/anime?offset=2000")],
      [2000, page([3])],
    ])

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        const url = new URL(input)
        requested.push(url)
        const offset = Number(url.searchParams.get("offset") ?? "0")
        const body = pages.get(offset)
        if (!body) throw new Error(`unexpected offset ${offset}`)
        return jsonResponse(body)
      })
    )

    const all = await clientGetAllAnime()

    expect(all.map((item) => item.node.id)).toEqual([1, 2, 3])
    expect(requested.map((url) => url.searchParams.get("offset"))).toEqual([
      "0",
      "1000",
      "2000",
    ])
    expect(requested[0].searchParams.get("limit")).toBe("1000")
  })

  it("stops when the server repeats the same paging.next", async () => {
    const repeatingNext = "http://localhost/api/mal/anime?offset=1000"
    let calls = 0

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1
        if (calls <= 2) return jsonResponse(page([1], repeatingNext))
        return jsonResponse(page([]))
      })
    )

    const all = await clientGetAllAnime()

    expect(calls).toBe(2)
    expect(all.map((item) => item.node.id)).toEqual([1])
  })
})
