import { supabase } from './supabase'

async function call(name, args) {
    const { data, error } = await supabase.rpc(name, args)
    if (error) throw error
    return data
}

export const listApiKeys = () => call('list_api_keys')

// Returns the full key, which can never be read again
export const createApiKey = (label) => call('create_api_key', { p_label: label })

export const revokeApiKey = (id) => call('revoke_api_key', { p_id: id })
