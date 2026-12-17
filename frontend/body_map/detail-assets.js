export const HEAD_OUTLINES = {
  front: "M100 10C64 10 42 37 42 78v29c0 49 24 101 58 118 34-17 58-69 58-118V78c0-41-22-68-58-68Z",
  back: "M100 10C64 10 42 37 42 80v33c0 44 23 94 58 112 35-18 58-68 58-112V80c0-43-22-70-58-70Z",
};

export const HEAD_ZONES = {
  front: [
    { id: "forehead", label: "Forehead", path: "M55 31Q100 13 145 31l-7 47q-38-15-76 0Z" },
    { id: "right-temple", label: "Right temple", path: "M42 67h24l-2 44H42Z" },
    { id: "left-temple", label: "Left temple", path: "M134 67h24v44h-22Z" },
    { id: "right-eye", label: "Right eye", path: "M57 82q13-13 30 0-14 19-30 2Z" },
    { id: "left-eye", label: "Left eye", path: "M113 82q17-13 30 0-16 17-30 2Z" },
    { id: "nose", label: "Nose", path: "M88 77h24l10 58q-22 16-44 0Z" },
    { id: "right-cheek", label: "Right cheek", path: "M46 106l34-10 8 41-27 24-15-17Z" },
    { id: "left-cheek", label: "Left cheek", path: "M154 106l-34-10-8 41 27 24 15-17Z" },
    { id: "lips", label: "Lips and mouth", path: "M75 146q25-14 50 0-25 27-50 0Z" },
    { id: "jaw-chin", label: "Jaw and chin", path: "M54 153l25 15q21 14 42 0l25-15q-13 52-46 70-33-18-46-70Z" },
    { id: "right-ear", label: "Right ear", path: "M30 78q15-11 16 10v53q-13 10-16-9Z" },
    { id: "left-ear", label: "Left ear", path: "M170 78q-15-11-16 10v53q13 10 16-9Z" },
  ],
  back: [
    { id: "back-head-upper", label: "Upper back of head", path: "M52 31q48-33 96 0l-4 68H56Z" },
    { id: "left-back-head", label: "Left back of head", path: "M43 83h57v85l-43 11q-14-37-14-70Z" },
    { id: "right-back-head", label: "Right back of head", path: "M100 83h57v26q0 33-14 70l-43-11Z" },
    { id: "left-ear", label: "Left ear", path: "M30 78q15-11 16 10v53q-13 10-16-9Z" },
    { id: "right-ear", label: "Right ear", path: "M170 78q-15-11-16 10v53q13 10 16-9Z" },
    { id: "nape", label: "Nape of neck", path: "M58 166q42 23 84 0-9 42-42 59-33-17-42-59Z" },
  ],
};
