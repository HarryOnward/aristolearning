import type { AppApi } from "../../shared/api";

declare module "*?url&no-inline" {
  const url: string;
  export default url;
}

declare global {
  interface Window {
    app: AppApi;
  }
}
