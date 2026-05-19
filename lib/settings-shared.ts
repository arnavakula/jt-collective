export const REP_KEYS = [
  'REP_NAME',
  'REP_ADDRESS',
  'REP_EMAIL',
  'REP_PHONE',
  'REP_LICENSE_NUMBER',
  'REP_LICENSE_TYPE',
] as const;

export type RepKey = (typeof REP_KEYS)[number];

export const REP_LICENSE_TYPES = ['PI_CLASS_C', 'FL_CPA', 'FL_BAR'] as const;
export type RepLicenseType = (typeof REP_LICENSE_TYPES)[number];

export type RepresentativeInfo = {
  name: string;
  address: string;
  email: string;
  phone: string;
  licenseNumber: string;
  licenseType: string;
};

export function isRepInfoComplete(info: RepresentativeInfo): boolean {
  return (
    !!info.name &&
    !!info.address &&
    !!info.email &&
    !!info.phone &&
    !!info.licenseNumber &&
    !!info.licenseType
  );
}
