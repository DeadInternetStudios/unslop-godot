# Multiplayer

Read this when the code uses `@rpc`, `MultiplayerSpawner`, `MultiplayerSynchronizer`, `ENetMultiplayerPeer` or `multiplayer`.

## The facts

- An RPC is declared with `@rpc(mode, sync, transfer_mode, channel)`. Mode is `"authority"` or `"any_peer"`, sync is `"call_remote"` or `"call_local"`, transfer is `"reliable"`, `"unreliable"` or `"unreliable_ordered"`.
- **Always write the transfer mode out.** The default that the parser registers is `"unreliable"` up to 4.5 and `"reliable"` from 4.6.
- The function must exist with the same signature on every peer. Godot compares a checksum of all RPCs.
- A call goes to the node at the same path on the other peer.
- Call with `rpc("method", args)` or `rpc_id(peer_id, "method", args)`, or in the Callable style `my_method.rpc(args)` and `my_method.rpc_id(id, args)`.

## Godot 3 networking

`remote`, `master`, `puppet`, `remotesync`, `rset`, `get_network_master()` and `is_network_master()` do not exist in Godot 4. The replacements are `@rpc`, `get_multiplayer_authority()` and `is_multiplayer_authority()`. Models keep writing the old ones.

## Mistakes

- **No authority check.** Input and movement run on every peer, so each client moves every player. Start with `if not is_multiplayer_authority(): return`, and call `set_multiplayer_authority(peer_id)` when the player is spawned.
- **`any_peer` without a check.** `@rpc("any_peer") func take_damage(amount)` lets any client hurt anyone. Look at `multiplayer.get_remote_sender_id()` and check on the server. Treat every message from a client as untrusted, because a wrong design here allows cheating.
- **Names that differ between peers.** A node spawned with an automatic name (`@Enemy@123`) is not at the same path on the other peer, so the RPC fails. Use `MultiplayerSpawner`, or give names that match (`enemy.name = "Enemy_%d" % id` and `add_child(enemy, true)`).
- **State sent by hand every frame.** `MultiplayerSynchronizer` replicates chosen properties, with intervals and visibility. Use it before a loop of `rpc()` calls.
- **Android.** The export preset needs the INTERNET permission, or all networking is blocked.
- **Secrets in the client.** A binary can be taken apart. Do not ship API keys in it. Private keys for TLS stay on the server.
