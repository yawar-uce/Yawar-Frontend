import { InventoryFrame } from './inventory/InventoryFrame';
import { CORRECTIONS_PATH, TITLE_CORRECTIONS } from './bloodType/bloodTypeText';

/** «Correcciones de tipo de sangre» (YAW-431): the donors who asked recruitment to review a confirmed blood type. */
export function StaffBloodTypeCorrections() {
  return (
    <InventoryFrame title={TITLE_CORRECTIONS} status="" loading={false} updatedAt={0} refreshing={false} onRefresh={() => undefined}>
      <p>{CORRECTIONS_PATH}</p>
    </InventoryFrame>
  );
}
