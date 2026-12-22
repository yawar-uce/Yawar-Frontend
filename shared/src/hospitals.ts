/**
 * The hospitals logistics can register a request for. TEMPORARY configuration: no operation lists them yet, so this repeats the
 * list of the backend (`DISTRIBUTION_HOSPITALS`, by default `quito-hcam,guayaquil-htmc`) and must change together with it. The
 * catalogue of blood banks and sites (RF-24) replaces it. The service has the last word: 400 with `code` `unknown-hospital`.
 */
export const HOSPITALS: ReadonlyArray<{ code: string; name: string }> = [
  { code: 'quito-hcam', name: 'Hospital Carlos Andrade Marín (Quito)' },
  { code: 'guayaquil-htmc', name: 'Hospital Teodoro Maldonado Carbo (Guayaquil)' },
];

/** The name of a hospital; its code when the list does not have it. */
export const hospitalText = (code: string): string => HOSPITALS.find((hospital) => hospital.code === code)?.name ?? code;
