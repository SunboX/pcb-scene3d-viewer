# PCB Scene3D Viewer 1.3.15

Two corrections in the selection inspector:

- The pattern of a CircuitJSON component is its footprint now, such as `Capacitor_SMD:C_0603_1608Metric`. It was the part type before, such as `simple_capacitor`. Components of a scene description carry it as `footprint`; the row is left out when a CircuitJSON board names none. Scenes without this field show `pattern` as before.
- A long title such as the German "Komponenteninspektor" no longer runs below the visibility button. It is hyphenated in the language of the page, or broken where no hyphenation is available.

The `pattern` of a component is unchanged, so models keep their place and raw model archives their names. See the [model format](model-format.md).
