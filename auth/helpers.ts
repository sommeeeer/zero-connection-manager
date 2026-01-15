import { createClient } from "@openauthjs/openauth/client";
import { Resource } from "sst/resource";

export const client = createClient({
  clientID: "web-app",
  issuer: Resource.AuthServer.url,
});
