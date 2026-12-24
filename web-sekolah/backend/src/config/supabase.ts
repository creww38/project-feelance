import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SECRET_KEY || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

if (!isSupabaseConfigured) {
  console.warn(
    '⚠️ SUPABASE_URL / SUPABASE_SECRET_KEY belum diatur — fitur yang memakai Supabase akan gagal, ' +
      'tetapi server tetap bisa start. Atur kedua env tersebut di .env untuk mengaktifkannya.'
  );
}

// createClient melempar error bila URL kosong, jadi pakai URL placeholder
// yang valid secara format agar import tidak crash saat env belum diatur.
// Query ke placeholder ini akan gagal dengan error jaringan yang jelas.
export const supabase: SupabaseClient = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseKey || 'placeholder-key',
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }
);

export const testConnection = async (): Promise<boolean> => {
  if (!isSupabaseConfigured) {
    console.warn('Supabase belum dikonfigurasi (SUPABASE_URL/SUPABASE_SECRET_KEY kosong)');
    return false;
  }
  try {
    const { error } = await supabase
      .from('users')
      .select('count', { count: 'exact', head: true });

    if (error) {
      console.error('Supabase query error:', JSON.stringify(error));
      return false;
    }

    console.log('Supabase connected successfully');
    return true;
  } catch (err) {
    console.error('Supabase connection error:', err instanceof Error ? err.message : err);
    return false;
  }
};

export default supabase;
