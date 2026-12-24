import { jobRules } from "./kit";
import { tinctureOf } from "./tincture";

// Core Tincture only observes uses; it has no potion-usage evaluation.
export const tincture = tinctureOf("PCT");
export const PCT = jobRules("PCT", [[tincture, 70]], "tincture");
