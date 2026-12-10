export declare const CONNECT_PATH: string;
export declare function buildManifest(
  source: Record<string, unknown>,
  base: string,
  dev: boolean,
): Record<string, unknown> & {
  name: string;
  permissions: string[];
  background: { service_worker: string };
  externally_connectable: { matches: string[] };
};
