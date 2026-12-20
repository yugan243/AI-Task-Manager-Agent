import axios from "axios";
import { supabase } from "@/lib/supabaseClient";

// Axios instance for the JARVIS backend.
const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:10000",
});

// Attach the logged-in user's Supabase access token to every request.
// The backend verifies this token and derives the user ID from it.
api.interceptors.request.use(async (config) => {
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.access_token) {
    config.headers.Authorization = `Bearer ${session.access_token}`;
  }
  return config;
});

export default api;
