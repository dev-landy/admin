import { EntityCell } from "@/components/EntityCell";

type PropertyIdentityValue = { propertyId: number; name: string; address?: string | null };

export function PropertyIdentity({ property }: { property: PropertyIdentityValue }) {
  return <EntityCell primary={property.name} secondary={property.address || "주소 미등록"} meta={`건물 #${property.propertyId}`} />;
}
