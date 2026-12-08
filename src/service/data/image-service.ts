import { inject, injectable } from "inversify"

import svgToMiniDataURI from 'mini-svg-data-uri'

import Hash from 'ipfs-only-hash'
import { ethers } from "ethers"

import { ImageRepository } from "../../repository/image-repository.js"
import { toSvg } from "jdenticon"

import invert from 'invert-color';
import { City, Team, Player, Image } from "../../repository/dtos.js"






@injectable()
class ImageService {

  @inject("ImageRepository")
  private imageRepository: ImageRepository

  constructor(
  ) { }

  get(_id: string): Image | undefined {
    return this.imageRepository.get(_id)
  }

  put(image: Image): Image {
    return this.imageRepository.put(image)
  }

  putIfAbsent(image: Image): Image {

    let existing = this.get(image.cid)

    if (!existing) {
      existing = this.imageRepository.create({
        cid: image.cid,
        svg: image.svg,
        dataFull: image.dataFull,
        data60x60: image.data60x60,
        data100x100: image.data100x100,
        data1024x1024: image.data1024x1024
      })
    }

    return existing

  }

  private encodeVarint(value: number): Uint8Array {

    let bytes: number[] = []

    while (value >= 128) {
      bytes.push((value % 128) | 128)
      value = Math.floor(value / 128)
    }

    bytes.push(value)

    return new Uint8Array(bytes)

  }

  public getSvgCid(svg: string): string {

    const data = new TextEncoder().encode(svg)

    if (data.length == 0 || data.length > 262144) {
      throw new Error("SVG must fit within a single IPFS block.")
    }

    // UnixFS File message
    const unixfs = ethers.concat([
      new Uint8Array([0x08, 0x02]),
      new Uint8Array([0x12]),
      this.encodeVarint(data.length),
      data,
      new Uint8Array([0x18]),
      this.encodeVarint(data.length)
    ])

    const unixfsBytes = ethers.getBytes(unixfs)

    // DAG-PB node containing the UnixFS message
    const dag = ethers.concat([
      new Uint8Array([0x0a]),
      this.encodeVarint(unixfsBytes.length),
      unixfsBytes
    ])

    // SHA-256 multihash
    const multihash = ethers.concat([
      new Uint8Array([0x12, 0x20]),
      ethers.sha256(dag)
    ])

    // CIDv0
    return ethers.encodeBase58(multihash)

  }

  newFromSvg(svg: string): Image {

    const cid = this.getSvgCid(svg)

    const image: Image = {
      _id: cid,
      svg: svg,
      cid: cid,
      dataFull: null,
      data60x60: null,
      data100x100: null,
      data1024x1024: null,
      dateCreated: null,
      lastUpdated: null
    }

    return image

  }

  getUrl(image: Image): string {

    if (!image.svg) return ""

    return this.getSVGURL(image)

  }

  getSVGURL(image: Image): string {

    if (!image.svg) return ""
    return this.svgToDataURL(image.svg)

  }

  public bufferToBlob(buffer: Uint8Array): Blob {

    return new Blob([new Uint8Array(buffer)], { type: "image/jpg" })

  }

  public blobToDataURL(blob): Promise<string> {

    let dataUrl

    return new Promise((resolve, reject) => {

      const fr = new FileReader()

      fr.onload = function () {
        dataUrl = fr.result
        resolve(dataUrl)
      }

      fr.onerror = function () {
        reject(fr.error)
      }

      fr.readAsDataURL(blob)
    })

  }

  public svgToDataURL(svgStr) {
    return svgToMiniDataURI(svgStr)

    // return "data:image/svg+xml;base64," + Buffer.from(svgStr).toString("base64")
  }

  getImageContent(image: Image): Uint8Array {
    return new TextEncoder().encode(image.svg ?? "")
  }

  public generateImage(player: Player): Image {

    let svg = this.getSVG(player._id)

    return this.newFromSvg(svg)

  }

  public generateGeneratingImage(): Image {

    let svg = this.getSVG('generating')

    return this.newFromSvg(svg)

  }

  public getSVG(_id:string) {

    return toSvg(`${_id}`, 500)

  }

  async createImageFromContent(data, thumbnail60Data, thumbnail100Data, thumbnail1024Data): Promise<Image> {

    const cid = await Hash.of(data)

    let logo: Image = {
      _id: cid,
      svg: null,
      dataFull: data,
      data60x60: thumbnail60Data ?? null,
      data100x100: thumbnail100Data ?? null,
      data1024x1024: thumbnail1024Data ?? null,
      cid: cid,
      dateCreated: null,
      lastUpdated: null
    }

    return this.putIfAbsent(logo)

  }


  getRatingClass(rating, averageRating) {

    if (rating - (rating * .80) > averageRating) {
      return "orange-bold"
    } else if (rating > averageRating) {
      return "orange"
    } else if (averageRating - (averageRating * .80) > rating) {
      return "blue-bold"
    } else if (averageRating > rating) {
      return "blue"
    }

  }

  formatRatio (num) {

    // Special case for 0 to format as .000
    if (num === 0) {
        return ".000";
    }

    // Format the number to always have 3 decimal places
    let numStr = num.toFixed(3)

    // Check if the number is less than 1 and greater than -1 but not 0
    if (num < 1 && num > -1 && num !== 0) {
        // Remove the leading 0
        numStr = numStr.replace(/^0/, '')
    }

    // Return the formatted string
    return numStr
  }

  hexToHSL(H) {
    // Convert hex to RGB first
    let r = 0, g = 0, b = 0;
    if (H.length == 4) {
      //@ts-ignore
      r = "0x" + H[1] + H[1];
      //@ts-ignore
      g = "0x" + H[2] + H[2];
      //@ts-ignore
      b = "0x" + H[3] + H[3];
    } else if (H.length == 7) {
      //@ts-ignore
      r = "0x" + H[1] + H[2];
      //@ts-ignore
      g = "0x" + H[3] + H[4];
      //@ts-ignore
      b = "0x" + H[5] + H[6];
    }
    // Then to HSL
    r /= 255;
    g /= 255;
    b /= 255;
    let cmin = Math.min(r,g,b),
        cmax = Math.max(r,g,b),
        delta = cmax - cmin,
        h = 0,
        s = 0,
        l = 0;

    if (delta == 0)
      h = 0;
    else if (cmax == r)
      h = ((g - b) / delta) % 6;
    else if (cmax == g)
      h = (b - r) / delta + 2;
    else
      h = (r - g) / delta + 4;

    h = Math.round(h * 60);

    if (h < 0)
      h += 360;

    l = (cmax + cmin) / 2;
    s = delta == 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
    s = +(s * 100).toFixed(1);
    l = +(l * 100).toFixed(1);

    return {
      h: h,
      s: s,
      l: l
    }

    // return "hsl(" + h + "," + s + "%," + l + "%)";
  }

  invertHex(hex) {
    //@ts-ignore
    let s = invert(hex)

    return s
  }


  getCityTeamLogoSVG(city, team) {

    const leftLetter = city.name[0].toUpperCase()
    const rightLetter = team.name[0].toUpperCase()

    const color1 = team.colors.color1; // Left background
    const color2 = team.colors.color2; // Right background

    return `
      <svg width="100" height="100" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
        <!-- Background split vertically -->
        <rect x="0" y="0" width="50" height="100" fill="${color1}" />
        <rect x="50" y="0" width="50" height="100" fill="${color2}" />

        <!-- Left letter: white fill, gray stroke -->
        <text x="25" y="70" text-anchor="middle"
              font-family="Arial Black, sans-serif"
              font-size="50" font-weight="900"
              fill="${color2}"
              stroke="#7a7a7a" stroke-width="1.5">
          ${leftLetter}
        </text>

        <!-- Right letter: same style -->
        <text x="75" y="70" text-anchor="middle"
              font-family="Arial Black, sans-serif"
              font-size="50" font-weight="900"
              fill="${color1}"
              stroke="#7a7a7a" stroke-width="1.5">
          ${rightLetter}
        </text>
      </svg>
    `;
  }

  getTeamLogoSVG( team) {

    const leftLetter = team.name[0].toUpperCase()

    const color1 = team.colors.color1; // Left background
    const color2 = team.colors.color2; // Right background

    return `
      <svg width="100" height="100" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
        <!-- Background split vertically -->
        <rect x="0" y="0" width="100" height="100" fill="${color1}" />  

        <!-- Left letter: white fill, gray stroke -->
        <text x="50" y="75" text-anchor="middle"
              font-family="Arial Black, sans-serif"
              font-size="75" font-weight="900"
              fill="${color2}"
              stroke="#7a7a7a" stroke-width="1.5">
          ${leftLetter}
        </text>

      </svg>
    `;
  }


  prepareCityTeamLogo(city:City, team:Team): Image {

    let svg = this.getCityTeamLogoSVG(city, team)

    return this.newFromSvg(svg)

  }


  prepareTeamLogo(team:Team): Image {

    let svg = this.getTeamLogoSVG(team)

    return this.newFromSvg(svg)

  }


  createCityTeamLogo(city:City, team:Team): Image {

    let logo = this.prepareCityTeamLogo(city, team)

    return this.putIfAbsent(logo)

  }


  createTeamLogo(team:Team): Image {

    let logo = this.prepareTeamLogo(team)

    return this.putIfAbsent(logo)

  }



}



export {
  ImageService
}