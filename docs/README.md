# Backend documentation

| Document                                     | Read it to understand…                                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| [architecture.md](architecture.md)           | How the code is organised: layers, modules, dependency rules and why. **Start here.**                                                             |
| [request-lifecycle.md](request-lifecycle.md) | What happens to a request from the socket to the response, per route family, including errors.                                                    |
| [data-flow.md](data-flow.md)                 | The data model, how tenant context is established, and how data moves for each major flow (auth, content, media, public reads, audit, migration). |
| [api-reference.md](api-reference.md)         | Every endpoint, its access rule, envelopes, error codes, pagination, and the legacy → v1 mapping.                                                 |
| [conventions.md](conventions.md)             | Naming, imports, how to add a module or content type, testing, and scripts.                                                                       |

Product requirements and the phased roadmap live in [`../../doc/`](../../doc/).
