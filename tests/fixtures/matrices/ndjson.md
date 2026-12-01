# NDJSON

How `NDJSONParser` transitions between observable buffer states and decodes or refuses lines across framing events and strictness modes.

## Reading

- Each row matches the parser's prior observable buffer state (`from`), the framing or control `event`, and the configured `mode`.
- A blank condition cell imposes no check; `|` matches any listed scalar.
- Every matching row concludes the next observable buffer state (`to`), emitted `output` (`records`, `nothing`, or `throws`), and error `code` (`absent`, `syntax`, or `record`).
- Both `empty` and `buffering` are non-terminal and mutually reachable; a throwing `parse` clears the buffer back to `empty`.

## Axes

| column | part      | from                                                                                                                                                                  |
| ------ | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| from   | condition | Observable buffer state before the call: `empty` or `buffering`                                                                                                       |
| event  | condition | Framing or control event: `emptyChunk`, `partial`, `completeLF`, `completeCRLF`, `completePartial`, `blankLines`, `invalidJSON`, `nonRecord`, `nonString`, or `clear` |
| mode   | condition | Parser strictness option: `strict` (`strict !== false`) or `lenient` (`strict === false`)                                                                             |
| to     | outcome   | Observable buffer state after the call: `empty` or `buffering`                                                                                                        |
| output | outcome   | Call output class: `records`, `nothing`, or `throws`                                                                                                                  |
| code   | outcome   | Thrown `NDJSONErrorCode` in lowercase (`syntax` or `record`), or `absent` when no error is thrown                                                                     |

## Transitions

| id        | from               | event           | mode              | to        | output  | code   | why                                                                                                          | state | today |
| --------- | ------------------ | --------------- | ----------------- | --------- | ------- | ------ | ------------------------------------------------------------------------------------------------------------ | ----- | ----- |
| ndjson-1  | empty              | emptyChunk      | strict \| lenient | empty     | nothing | absent | An empty chunk in empty state emits nothing and stays empty in strict and lenient modes.                     | holds |       |
| ndjson-2  | buffering          | emptyChunk      | strict \| lenient | buffering | nothing | absent | An empty chunk while buffering emits nothing and preserves the buffered partial line in both modes.          | holds |       |
| ndjson-3  | empty \| buffering | partial         | strict \| lenient | buffering | nothing | absent | A non-empty partial chunk without LF appends to the buffer and stays or enters buffering in both modes.      | holds |       |
| ndjson-4  | empty \| buffering | completeLF      | strict \| lenient | empty     | records | absent | A complete LF-terminated record line from empty or buffering emits records and leaves the buffer empty.      | holds |       |
| ndjson-5  | empty \| buffering | completeCRLF    | strict \| lenient | empty     | records | absent | A complete CRLF-terminated record line from empty or buffering strips CR, emits records, and leaves empty.   | holds |       |
| ndjson-6  | empty \| buffering | completePartial | strict \| lenient | buffering | records | absent | Complete lines followed by a trailing partial emit records and leave the parser buffering the tail.          | holds |       |
| ndjson-7  | empty \| buffering | blankLines      | strict \| lenient | empty     | nothing | absent | Complete empty or whitespace-only lines skip cleanly in strict and lenient modes and leave the buffer empty. | holds |       |
| ndjson-8  | empty \| buffering | invalidJSON     | strict            | empty     | throws  | syntax | A malformed JSON line in strict mode throws a SYNTAX error and clears the buffer back to empty.              | holds |       |
| ndjson-9  | empty \| buffering | invalidJSON     | lenient           | empty     | nothing | absent | A malformed JSON line in lenient mode is skipped, emits nothing, and leaves the buffer empty.                | holds |       |
| ndjson-10 | empty \| buffering | nonRecord       | strict            | empty     | throws  | record | A valid non-object JSON line in strict mode throws a RECORD error and clears the buffer back to empty.       | holds |       |
| ndjson-11 | empty \| buffering | nonRecord       | lenient           | empty     | nothing | absent | A valid non-object JSON line in lenient mode is skipped, emits nothing, and leaves the buffer empty.         | holds |       |
| ndjson-12 | empty \| buffering | nonString       | strict \| lenient | empty     | throws  | syntax | A non-string chunk throws a SYNTAX error in both strict and lenient modes and clears the buffer to empty.    | holds |       |
| ndjson-13 | empty \| buffering | clear           | strict \| lenient | empty     | nothing | absent | Calling clear drops any buffered partial line in strict and lenient modes and leaves the state empty.        | holds |       |
