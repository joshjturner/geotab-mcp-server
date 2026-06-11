/** Subset of MyGeotab entity fields this server reads. All references arrive as { id }. */

export interface EntityRef {
  id: string;
}

export interface Device {
  id: string;
  name?: string;
  serialNumber?: string;
  vehicleIdentificationNumber?: string;
  licensePlate?: string;
  licenseState?: string;
  deviceType?: string;
  activeTo?: string;
  comment?: string;
}

export interface DeviceStatusInfo {
  device?: EntityRef;
  driver?: EntityRef | "UnknownDriverId";
  latitude?: number;
  longitude?: number;
  speed?: number; // km/h
  bearing?: number;
  dateTime?: string;
  isDriving?: boolean;
  isDeviceCommunicating?: boolean;
  currentStateDuration?: string;
}

export interface Trip {
  id?: string;
  device?: EntityRef;
  driver?: EntityRef | "UnknownDriverId";
  start?: string;
  stop?: string;
  distance?: number; // km
  drivingDuration?: string; // "HH:MM:SS" or "d.HH:MM:SS"
  stopDuration?: string;
  idlingDuration?: string;
  maximumSpeed?: number; // km/h
  averageSpeed?: number; // km/h
}

export interface FaultData {
  id?: string;
  dateTime?: string;
  device?: EntityRef;
  diagnostic?: EntityRef;
  controller?: EntityRef;
  failureMode?: EntityRef;
  faultState?: string;
  count?: number;
  malfunctionLamp?: boolean;
  amberWarningLamp?: boolean;
  redStopLamp?: boolean;
}

export interface Diagnostic {
  id: string;
  name?: string;
  code?: number;
  diagnosticType?: string;
  source?: EntityRef | { id: string; name?: string };
}

export interface User {
  id: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  isDriver?: boolean;
}
