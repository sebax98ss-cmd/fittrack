import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';

export const SUPABASE_URL = 'https://wrgkyzhcfqcdjxbbxnla.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_UHQ75mDb-RQ0VmRgxqiu4w_lqq-ic2R';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
