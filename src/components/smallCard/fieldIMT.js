import { utilCalculateIMT } from './utilCalculateIMT';

export const fieldIMT = (weight, height) => {
  const imt = utilCalculateIMT(weight, height);
  return imt && imt !== 'N/A' ? (
    <span>ІМТ {imt}</span>
  ) : null;
};
