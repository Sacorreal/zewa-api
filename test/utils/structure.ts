/** Respuesta de `GET /tenant/structure` y `GET /admin/clients/:id/structure`. */
export interface StructureBody {
  scheme: { sectionLabel: string | null; unitLabel: string };
  sections: {
    section: string | null;
    units: { id: string; unit: string }[];
  }[];
}
