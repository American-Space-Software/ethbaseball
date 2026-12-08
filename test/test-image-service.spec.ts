import assert from "node:assert/strict"

import Hash from "ipfs-only-hash"

import { ImageService } from "../src/service/data/image-service.js"


describe("ImageService", () => {

    let imageService: ImageService

    beforeEach(() => {
        imageService = new ImageService()
    })

    describe("getSvgCid", () => {

        it("generates the same CID as ipfs-only-hash", async () => {

            const svg = imageService.getSVG("player-1")

            const expected = await Hash.of(svg)
            const actual = imageService.getSvgCid(svg)

            assert.equal(actual, expected)
        })

        it("generates compatible CIDs for multiple player images", async () => {

            for (let i = 0; i < 100; i++) {

                const svg = imageService.getSVG(`player-${i}`)

                assert.equal(imageService.getSvgCid(svg), await Hash.of(svg))
            }
        })

        it("generates the same CID for identical SVG content", () => {

            const svg = imageService.getSVG("player-1")

            assert.equal(
                imageService.getSvgCid(svg),
                imageService.getSvgCid(svg)
            )
        })

        it("generates different CIDs for different SVG content", () => {

            const first = imageService.getSVG("player-1")
            const second = imageService.getSVG("player-2")

            assert.notEqual(
                imageService.getSvgCid(first),
                imageService.getSvgCid(second)
            )
        })

        it("generates a CIDv0 identifier", () => {

            const svg = imageService.getSVG("player-1")
            const cid = imageService.getSvgCid(svg)

            assert.match(cid, /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/)
        })

        it("supports UTF-8 content", async () => {

            const svg = `<svg><text>José García</text></svg>`

            assert.equal(imageService.getSvgCid(svg), await Hash.of(svg))
        })

        it("supports multibyte Unicode characters", async () => {

            const svg = `<svg><text>日本語 ⚾</text></svg>`

            assert.equal(imageService.getSvgCid(svg), await Hash.of(svg))
        })

        it("preserves whitespace when calculating CIDs", async () => {

            const svg = `
                <svg>
                    <text>Test</text>
                </svg>
            `

            assert.equal(imageService.getSvgCid(svg), await Hash.of(svg))
        })

        it("supports different content sizes and varint boundaries", async () => {

            for (let size of [1, 127, 128, 255, 256, 16383, 16384, 262144]) {

                const content = "a".repeat(size)

                assert.equal(
                    imageService.getSvgCid(content),
                    await Hash.of(content),
                    `CID mismatch for content size ${size}`
                )
            }
        })

        it("rejects empty content", () => {

            assert.throws(() => {
                imageService.getSvgCid("")
            }, /single IPFS block/)
        })

        it("rejects content requiring multiple IPFS blocks", () => {

            assert.throws(() => {
                imageService.getSvgCid("a".repeat(262145))
            }, /single IPFS block/)
        })

        it("enforces the block size limit using UTF-8 bytes rather than characters", () => {

            assert.throws(() => {
                imageService.getSvgCid("é".repeat(131073))
            }, /single IPFS block/)
        })

    })

    describe("newFromSvg", () => {

        it("creates a complete image DTO synchronously", () => {

            const svg = imageService.getSVG("player-1")

            const image = imageService.newFromSvg(svg)

            assert.deepEqual(image, {
                _id: imageService.getSvgCid(svg),
                cid: imageService.getSvgCid(svg),
                svg: svg,
                dataFull: null,
                data60x60: null,
                data100x100: null,
                data1024x1024: null,
                dateCreated: null,
                lastUpdated: null
            })
        })

        it("assigns the CID as the image id", () => {

            const svg = imageService.getSVG("player-1")
            const image = imageService.newFromSvg(svg)

            assert.equal(image._id, image.cid)
        })

        it("generates an image with a compatible IPFS CID", async () => {

            const svg = imageService.getSVG("player-1")
            const image = imageService.newFromSvg(svg)

            assert.equal(image.cid, await Hash.of(svg))
        })

        it("returns identical image DTOs for identical content", () => {

            const svg = imageService.getSVG("player-1")

            assert.deepEqual(
                imageService.newFromSvg(svg),
                imageService.newFromSvg(svg)
            )
        })

    })

    describe("generateGeneratingImage", () => {

        it("generates the placeholder image synchronously", () => {

            const image = imageService.generateGeneratingImage()
            const svg = imageService.getSVG("generating")

            assert.equal(image.svg, svg)
            assert.equal(image.cid, imageService.getSvgCid(svg))
            assert.equal(image._id, image.cid)
        })

        it("preserves the existing placeholder image CID", async () => {

            const image = imageService.generateGeneratingImage()
            const svg = imageService.getSVG("generating")

            assert.equal(image.cid, await Hash.of(svg))
        })

    })

    describe("getSVG", () => {

        it("generates SVG markup", () => {

            const svg = imageService.getSVG("player-1")

            assert.ok(svg.startsWith("<svg"))
            assert.ok(svg.endsWith("</svg>"))
        })

        it("generates identical SVGs for identical ids", () => {

            assert.equal(
                imageService.getSVG("player-1"),
                imageService.getSVG("player-1")
            )
        })

        it("generates different SVGs for different ids", () => {

            assert.notEqual(
                imageService.getSVG("player-1"),
                imageService.getSVG("player-2")
            )
        })

    })

    describe("getImageContent", () => {

        it("returns the SVG content as UTF-8 bytes", () => {

            const svg = imageService.getSVG("player-1")
            const image = imageService.newFromSvg(svg)

            assert.deepEqual(
                imageService.getImageContent(image),
                new TextEncoder().encode(svg)
            )
        })

        it("returns bytes that generate the same IPFS CID", async () => {

            const svg = imageService.getSVG("player-1")
            const image = imageService.newFromSvg(svg)

            const content = imageService.getImageContent(image)

            assert.equal(await Hash.of(content), image.cid)
        })

    })

    describe("getSVGURL", () => {

        it("generates an SVG data URL", () => {

            const image = imageService.generateGeneratingImage()

            assert.ok(imageService.getSVGURL(image).startsWith("data:image/svg+xml,"))
        })

        it("returns an empty string when SVG content is null", () => {

            const image = imageService.generateGeneratingImage()

            image.svg = null

            assert.equal(imageService.getSVGURL(image), "")
        })

    })

    describe("getUrl", () => {

        it("returns the SVG data URL for an SVG image", () => {

            const image = imageService.generateGeneratingImage()

            assert.equal(
                imageService.getUrl(image),
                imageService.getSVGURL(image)
            )
        })

        it("returns an empty string when SVG content is null", () => {

            const image = imageService.generateGeneratingImage()

            image.svg = null

            assert.equal(imageService.getUrl(image), "")
        })

    })

})