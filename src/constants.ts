export const SERVER_NAME = "geotab-mcp-server";
export const SERVER_VERSION = "0.1.0";

// Maximum characters in a single tool response before truncation kicks in.
export const CHARACTER_LIMIT = 25000;

// Hard caps on how many entities we pull from the Geotab API per call.
export const MAX_DEVICES = 1000;
export const MAX_TRIPS = 500;
export const MAX_FAULTS = 1000;

// Cap on unique diagnostic lookups when resolving fault code names.
export const MAX_DIAGNOSTIC_LOOKUPS = 50;

export const DEFAULT_GEOTAB_SERVER = "my.geotab.com";
