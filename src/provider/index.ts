import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import FoxpostFulfillmentService from "./service.js"

export default ModuleProvider(Modules.FULFILLMENT, {
  services: [FoxpostFulfillmentService],
})
