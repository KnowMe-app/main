import { utilCalculateAge } from "./utilCalculateAge";

export const fieldBirth = birth => {
  const age = utilCalculateAge(birth);

  return age !== null ? (
    <b>{age}р</b>
  ) : null;
};
