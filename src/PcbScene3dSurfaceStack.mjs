import { PcbScene3dCopperPrismBuilder } from './PcbScene3dCopperPrismBuilder.mjs'

/**
 * Outward heights in mil, relative to the substrate on either face.
 * All copper, solder and printing use the same board datum. The finished
 * copper foil has one thickness where a trace joins a pour.
 */
export class PcbScene3dSurfaceStack {
    static mask = 0.4
    static copperCenter = 0.05
    static copper =
        this.copperCenter + PcbScene3dCopperPrismBuilder.halfThicknessMil()
    static covered = this.copper + this.mask
    static track = this.covered
    /**
     * Rise of covered routes and texts over pours of another color. About one
     * micrometer is too little to see, but enough for the depth buffer.
     */
    static routeRise = 0.05
    static viaLip = 0.26
    static inkClearance = 0.075
    static paste = this.copper + 0.23
    static inkPlane =
        Math.max(this.track + this.viaLip, this.paste + 0.4) + this.inkClearance
}
