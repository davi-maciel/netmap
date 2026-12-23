"use client";

import React, { useEffect, useState } from "react";
import { createApiKey, listApiKeys, revokeApiKey } from "../lib/apiKeys";

const formatDate = (date) =>
  new Date(date).toLocaleDateString(undefined, { dateStyle: "medium" });

const agentInstructions = (key) => `You can manage my NetMap contacts (add, search, edit, delete) through its API.

API key: ${key}
Instructions: ${window.location.origin}/api

Read the instructions first, then check the key with GET ${window.location.origin}/api/me. Keep the key secret.`;

/**
 * ApiKeysCard - Create and revoke the keys that let agents manage the network
 * - Opens from the bottom-right corner, next to its button
 * - A new key is shown only once, ready to paste into an agent
 */
const ApiKeysCard = ({ onClose, onNotification }) => {
  const [keys, setKeys] = useState(null); // null while loading
  const [label, setLabel] = useState("");
  const [newKey, setNewKey] = useState(null);
  const [isCreating, setIsCreating] = useState(false);

  const notifyError = (message, error) => {
    console.error(message, error);
    onNotification({ message, type: "error" });
  };

  const refresh = async () => {
    try {
      setKeys(await listApiKeys());
    } catch (error) {
      setKeys([]);
      notifyError("Failed to load API keys.", error);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setIsCreating(true);
    try {
      setNewKey(await createApiKey(label));
      setLabel("");
      await refresh();
    } catch (error) {
      notifyError(
        error.code === "PT409" ? error.message : "Failed to create API key.",
        error
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleRevoke = async (apiKey) => {
    if (
      !window.confirm(
        `Revoke "${apiKey.label}"? Agents using this key will lose access immediately.`
      )
    ) {
      return;
    }
    try {
      await revokeApiKey(apiKey.id);
      if (newKey?.id === apiKey.id) setNewKey(null);
      await refresh();
    } catch (error) {
      notifyError("Failed to revoke API key.", error);
    }
  };

  const handleCopy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotification({ message: "Copied to clipboard", type: "success" });
    } catch (error) {
      notifyError("Could not copy. Select the text and copy it manually.", error);
    }
  };

  return (
    <div className="absolute bottom-5 right-5 z-20 w-96 max-w-[calc(100vw-40px)] max-h-[calc(100vh-40px)] bg-white/80 backdrop-blur-md border border-white/30 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
      <div className="flex items-center justify-between p-4 border-b border-gray-200/50 flex-shrink-0">
        <h2 className="text-lg font-semibold text-gray-900">API keys</h2>
        <button
          onClick={onClose}
          aria-label="Close"
          className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-black/5 text-gray-500 hover:text-gray-800 transition-colors"
        >
          ✕
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        <p className="text-sm text-gray-700">
          A key lets an AI agent add, edit and delete people in your network.{" "}
          <a
            href="/api"
            target="_blank"
            className="text-blue-600 hover:underline"
          >
            See what agents can do
          </a>
        </p>

        {newKey && (
          <div className="p-3 bg-blue-50/80 border border-blue-100 rounded-lg space-y-3">
            <p className="text-sm font-medium text-gray-900">
              Copy this now. You won&apos;t be able to see it again.
            </p>
            <code className="block text-xs text-gray-800 break-all select-all">
              {newKey.key}
            </code>
            <div className="flex gap-2">
              <button
                onClick={() => handleCopy(agentInstructions(newKey.key))}
                className="flex-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-all"
              >
                Copy for an agent
              </button>
              <button
                onClick={() => handleCopy(newKey.key)}
                className="px-3 py-2 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg transition-all"
              >
                Copy key only
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleCreate} className="flex gap-2">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={100}
            required
            aria-label="Key name"
            placeholder="Name, e.g. Claude"
            className="flex-1 min-w-0 px-3 py-2 bg-white/50 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all text-sm"
          />
          <button
            type="submit"
            disabled={isCreating}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-all"
          >
            Create key
          </button>
        </form>

        {keys?.length === 0 && (
          <p className="text-sm text-gray-500">No keys yet.</p>
        )}
        {keys?.map((apiKey) => (
          <div
            key={apiKey.id}
            className="flex items-center gap-2 p-3 bg-white/70 border border-gray-200/50 rounded-lg"
          >
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-gray-900 truncate">
                {apiKey.label}
              </div>
              <div className="text-xs text-gray-600 mt-0.5">
                {apiKey.key_prefix}… ·{" "}
                {apiKey.last_used_at
                  ? `Last used ${formatDate(apiKey.last_used_at)}`
                  : "Never used"}
              </div>
            </div>
            <button
              onClick={() => handleRevoke(apiKey)}
              className="px-3 py-1.5 text-sm font-medium bg-red-50 text-red-700 hover:bg-red-100 rounded-lg transition-colors"
            >
              Revoke
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default ApiKeysCard;
