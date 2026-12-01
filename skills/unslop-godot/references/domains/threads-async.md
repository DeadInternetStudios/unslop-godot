# Threads and async

Read this when the code uses `Thread`, `WorkerThreadPool`, `Mutex`, `call_deferred` or a long `await`.

## What is safe

- The active scene tree is not thread-safe. From a thread, change it with `call_deferred()` or `set_deferred()`: `node.add_child.call_deferred(child)`.
- Building a node subtree that is not in the tree yet is fine in a thread. Add it to the tree with a deferred call.
- Physics and rendering are not thread-safe by default.
- Calls that go to the GPU (making textures, reading image data from a viewport) stall the thread until the renderer syncs. Keep them out of threads and out of per-frame code.
- Making a thread is slow, most of all on Windows. Make threads early, or use `WorkerThreadPool`.

## Mistakes

- **The tree touched from a thread.** In a function given to `Thread.start()` or `WorkerThreadPool.add_task()`: `add_child`, `queue_free`, changing nodes that are in the tree, and signals that update the UI. Return the data and apply it on the main thread, or defer the call.
- **A thread that is never joined.** `Thread.start()` without `wait_to_finish()` gives warnings and leaks at exit. For work that nobody waits for, use `WorkerThreadPool`.
- **`await` is not parallel.** `await heavy_function()` yields until a signal and then goes on. If the function is heavy on the CPU, it still freezes the frame. Move it to a thread or split it over frames.
- **Shared arrays and dictionaries without a `Mutex`.** Two threads that use the same container need a `Mutex` around each access.

## Loading screens

Do not build a loading screen by hand with threads. `ResourceLoader.load_threaded_request()` is the tool. See `resources-data.md`.
