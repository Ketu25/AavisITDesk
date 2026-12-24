import { NextResponse, type NextRequest } from "next/server";
import { apiError, requireApiAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { departmentOrderSchema } from "@/lib/validation";
import { throwDbError } from "@/lib/db-error";

/**
 * Replaces the department order in one go. The database function refuses a
 * list that is not exactly the current set of departments, so a page that went
 * stale while the admin was dragging gets told so instead of scrambling the
 * order.
 */
export async function PUT(request: NextRequest) {
  try {
    await requireApiAdmin();
    const { ids } = departmentOrderSchema.parse(await request.json());

    const supabase = await createClient();
    const { error } = await supabase.rpc("reorder_departments", { p_ids: ids });
    if (error) throwDbError(error, "The new order could not be saved.");

    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
