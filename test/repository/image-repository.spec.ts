import assert from "node:assert/strict"

import { Container } from "inversify"

import { getContainer } from "../inversify.config.js"
import { SchemaService } from "../../src/service/data/schema-service.js"
import { ImageRepository } from "../../src/repository/image-repository.js"
import type { Image } from "../../src/repository/dtos.js"


describe("ImageRepository", () => {

    let container: Container
    let schemaService: SchemaService
    let repository: ImageRepository

    function createImage(_id: string = "image-1"): Image {
        return {
            _id: _id,
            cid: "cid-1",
            svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
            dataFull: Buffer.from([0, 1, 2, 3, 255]),
            data100x100: Buffer.from([10, 11, 12]),
            data1024x1024: Buffer.from([20, 21, 22]),
            data60x60: Buffer.from([30, 31, 32])
        }
    }

    beforeEach(async () => {
        container = getContainer()
        schemaService = container.get(SchemaService)

        await schemaService.load()

        repository = container.get<ImageRepository>("ImageRepository")
    })

    afterEach(() => {
        schemaService.close()
    })

    it("returns undefined when an image does not exist", () => {
        assert.equal(repository.get("missing"), undefined)
    })

    it("creates an image", () => {
        const image = createImage()

        const saved = repository.put(image)

        assert.equal(saved._id, image._id)
        assert.equal(saved.cid, image.cid)
        assert.equal(saved.svg, image.svg)
        assert.deepEqual(saved.dataFull, image.dataFull)
        assert.deepEqual(saved.data100x100, image.data100x100)
        assert.deepEqual(saved.data1024x1024, image.data1024x1024)
        assert.deepEqual(saved.data60x60, image.data60x60)
        assert.ok(saved.dateCreated)
        assert.ok(saved.lastUpdated)
    })

    it("retrieves a saved image", () => {
        const image = repository.put(createImage())

        assert.deepEqual(repository.get("image-1"), image)
    })

    it("preserves the explicitly assigned id", () => {
        const image = repository.put(createImage("custom-image-id"))

        assert.equal(image._id, "custom-image-id")
        assert.deepEqual(repository.get("custom-image-id"), image)
    })

    it("supports an SVG-only image", () => {
        const image = repository.put({
            _id: "image-1",
            cid: "cid-1",
            svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
        })

        assert.ok(image.svg)
        assert.equal(image.dataFull, null)
        assert.equal(image.data100x100, null)
        assert.equal(image.data1024x1024, null)
        assert.equal(image.data60x60, null)

        assert.deepEqual(repository.get("image-1"), image)
    })

    it("supports a binary-only image", () => {
        const image = repository.put({
            _id: "image-1",
            cid: "cid-1",
            dataFull: Buffer.from([0, 1, 2, 255])
        })

        assert.equal(image.svg, null)
        assert.deepEqual(image.dataFull, Buffer.from([0, 1, 2, 255]))
        assert.equal(image.data100x100, null)
        assert.equal(image.data1024x1024, null)
        assert.equal(image.data60x60, null)
    })

    it("supports an image without SVG or binary data", () => {
        const image = repository.put({
            _id: "image-1",
            cid: "cid-1"
        })

        assert.equal(image.svg, null)
        assert.equal(image.dataFull, null)
        assert.equal(image.data100x100, null)
        assert.equal(image.data1024x1024, null)
        assert.equal(image.data60x60, null)
    })

    it("supports Uint8Array image data", () => {
        const data = new Uint8Array([0, 128, 255])

        const image = repository.put({
            _id: "image-1",
            cid: "cid-1",
            dataFull: data,
            data100x100: data,
            data1024x1024: data,
            data60x60: data
        })

        assert.deepEqual(image.dataFull, Buffer.from(data))
        assert.deepEqual(image.data100x100, Buffer.from(data))
        assert.deepEqual(image.data1024x1024, Buffer.from(data))
        assert.deepEqual(image.data60x60, Buffer.from(data))
    })

    it("preserves all possible byte values in binary data", () => {
        const data = Buffer.from(
            Array.from({ length: 256 }, (_, index) => index)
        )

        repository.put({
            _id: "image-1",
            cid: "cid-1",
            dataFull: data
        })

        const image = repository.get("image-1")

        assert.deepEqual(image?.dataFull, data)
    })

    it("preserves large binary images", () => {
        const data = Buffer.alloc(1024 * 1024, 255)

        repository.put({
            _id: "image-1",
            cid: "cid-1",
            dataFull: data
        })

        const image = repository.get("image-1")

        assert.deepEqual(image?.dataFull, data)
    })

    it("distinguishes empty binary data from null", () => {
        const image = repository.put({
            _id: "image-1",
            cid: "cid-1",
            dataFull: Buffer.alloc(0),
            data100x100: null
        })

        assert.deepEqual(image.dataFull, Buffer.alloc(0))
        assert.equal(image.data100x100, null)
    })

    it("preserves SVG content containing Unicode characters", () => {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>日本語 ⚾</text></svg>'

        repository.put({
            _id: "image-1",
            cid: "cid-1",
            svg: svg
        })

        assert.equal(repository.get("image-1")?.svg, svg)
    })

    it("updates an existing image", () => {
        const image = repository.put(createImage())

        image.cid = "cid-2"
        image.svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect /></svg>'
        image.dataFull = Buffer.from([100, 101, 102])
        image.data100x100 = Buffer.from([110, 111, 112])
        image.data1024x1024 = Buffer.from([120, 121, 122])
        image.data60x60 = Buffer.from([130, 131, 132])

        repository.put(image)

        const saved = repository.get("image-1")

        assert.equal(saved?.cid, image.cid)
        assert.equal(saved?.svg, image.svg)
        assert.deepEqual(saved?.dataFull, image.dataFull)
        assert.deepEqual(saved?.data100x100, image.data100x100)
        assert.deepEqual(saved?.data1024x1024, image.data1024x1024)
        assert.deepEqual(saved?.data60x60, image.data60x60)
    })

    it("clears nullable image fields when updating", () => {
        const image = repository.put(createImage())

        image.svg = null
        image.dataFull = null
        image.data100x100 = null
        image.data1024x1024 = null
        image.data60x60 = null

        const updated = repository.put(image)

        assert.equal(updated.svg, null)
        assert.equal(updated.dataFull, null)
        assert.equal(updated.data100x100, null)
        assert.equal(updated.data1024x1024, null)
        assert.equal(updated.data60x60, null)
    })

    it("supports multiple images", () => {
        const first = repository.put(createImage("image-1"))

        const secondImage = createImage("image-2")
        secondImage.cid = "cid-2"

        const second = repository.put(secondImage)

        assert.deepEqual(repository.get("image-1"), first)
        assert.deepEqual(repository.get("image-2"), second)
    })

    it("does not modify unrelated images when updating", () => {
        const first = repository.put(createImage("image-1"))

        const secondImage = createImage("image-2")
        secondImage.cid = "cid-2"

        const second = repository.put(secondImage)

        first.svg = "<svg></svg>"
        first.dataFull = Buffer.from([100])

        repository.put(first)

        assert.deepEqual(repository.get("image-2"), second)
    })

    it("does not create duplicate images when putting the same id", () => {
        repository.put(createImage())
        repository.put(createImage())

        const row = schemaService.getDatabase().prepare(`
            SELECT COUNT(*) AS count
            FROM image
            WHERE _id = ?
        `).get("image-1") as { count: number }

        assert.equal(row.count, 1)
    })

    it("supports multiple images with the same cid", () => {
        const first = repository.put(createImage("image-1"))
        const second = repository.put(createImage("image-2"))

        assert.equal(first.cid, second.cid)
        assert.deepEqual(repository.get("image-1"), first)
        assert.deepEqual(repository.get("image-2"), second)
    })

    it("preserves the original creation date when updating", () => {
        const image = createImage()

        image.dateCreated = "2025-01-01T00:00:00.000Z"

        repository.put(image)

        image.dateCreated = "2026-01-01T00:00:00.000Z"
        image.svg = "<svg></svg>"

        const updated = repository.put(image)

        assert.equal(updated.dateCreated, "2025-01-01T00:00:00.000Z")
    })

    it("updates the last updated timestamp when updating", () => {
        const image = repository.put(createImage())

        schemaService.getDatabase().prepare(`
            UPDATE image
            SET lastUpdated = ?
            WHERE _id = ?
        `).run("2025-01-01T00:00:00.000Z", "image-1")

        image.svg = "<svg></svg>"

        const updated = repository.put(image)

        assert.ok(updated.lastUpdated)
        assert.ok(updated.lastUpdated > "2025-01-01T00:00:00.000Z")
    })

    it("rejects an image without an id", () => {
        const image = createImage()
        delete image._id

        assert.throws(() => {
            repository.put(image)
        })

        assert.equal(repository.get("image-1"), undefined)
    })

    it("rejects an image with a null cid", () => {
        const image = createImage()

        image.cid = null as unknown as string

        assert.throws(() => {
            repository.put(image)
        }, /NOT NULL constraint failed/)
    })

    it("commits an image created inside a successful transaction", () => {
        schemaService.transaction(() => {
            repository.put(createImage())
        })

        assert.ok(repository.get("image-1"))
    })

    it("rolls back an image created inside a failed transaction", () => {
        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put(createImage())

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.equal(repository.get("image-1"), undefined)
    })

    it("rolls back changes to an existing image", () => {
        const original = repository.put(createImage())

        assert.throws(() => {
            schemaService.transaction(() => {
                repository.put({
                    ...original,
                    svg: "<svg></svg>",
                    dataFull: Buffer.from([100, 101, 102]),
                    data100x100: null
                })

                throw new Error("Rollback")
            })
        }, /Rollback/)

        assert.deepEqual(repository.get("image-1"), original)
    })

})