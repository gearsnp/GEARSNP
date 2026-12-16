import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { revalidateStore } from "@/lib/revalidate";
import { prepareUpload, IMAGE_PRESETS, UPLOAD_CACHE_CONTROL } from "@/lib/image-optimizer";

export async function POST(request: NextRequest) {
  try {
    const supabase = await supabaseServer();
    
    // Check authentication
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Check if user is admin or staff
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (!profile || !["admin", "staff"].includes(profile.role)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const formData = await request.formData();
    const name = formData.get("name") as string;
    const slug = formData.get("slug") as string;
    const description = formData.get("description") as string | null;
    const primary_color = formData.get("primary_color") as string;
    const secondary_color = formData.get("secondary_color") as string;
    const is_active = formData.get("is_active") === "true";
    const logoFile = formData.get("logo") as File | null;

    let logo_url = null;

    // Upload logo if provided
    if (logoFile) {
      const prepared = await prepareUpload(logoFile, IMAGE_PRESETS.logo);
      const fileExt = prepared.ext;
      const fileName = `${Date.now()}.${fileExt}`;
      const filePath = `team-logos/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from("team-logos")
        .upload(filePath, prepared.body, {
          contentType: prepared.contentType,
          cacheControl: UPLOAD_CACHE_CONTROL,
          upsert: false,
        });

      if (uploadError) {
        return NextResponse.json({ error: uploadError.message }, { status: 400 });
      }

      const { data: { publicUrl } } = supabase.storage
        .from("team-logos")
        .getPublicUrl(filePath);

      logo_url = publicUrl;
    }

    // Insert team
    const { data, error } = await supabase
      .from("teams")
      .insert({
        name,
        slug,
        description,
        primary_color,
        secondary_color,
        logo_url,
        is_active,
      })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    revalidateStore();
    return NextResponse.json(data, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
