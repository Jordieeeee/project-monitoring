/**
 * The 48 barangays of the City of Tanauan, Batangas.
 *
 * TWD's service area is Tanauan City, so every project location is one of
 * these. Free-typing them produced "Brgy. Boot Tanauna City", "Brgy.Ople,
 * Tanauan City Batangas" and "Brgy. Bsu" in the live registry — three
 * different shapes, one of them a barangay that does not exist and one a
 * misspelling of the city. A registry whose output reaches a board and a
 * transparency disclosure cannot have four spellings of one barangay.
 *
 * ⚠️ SOURCE: PhilAtlas (https://www.philatlas.com/luzon/r04a/batangas/tanauan.html),
 * which publishes the PSA barangay list; the count matches the 48 stated by the
 * city. Names are as PhilAtlas writes them. **Have TWD confirm this against the
 * LGU's own list before go-live** — barangay names get renamed and split, and
 * this file is the one place to correct them.
 *
 * Client-safe: no database, no secrets, no authorization.
 */

export const TANAUAN_BARANGAYS = [
	"Altura Bata",
	"Altura Matanda",
	"Altura-South",
	"Ambulong",
	"Bagbag",
	"Bagumbayan",
	"Balele",
	"Banadero",
	"Banjo East",
	"Banjo Laurel",
	"Bilog-bilog",
	"Boot",
	"Cale",
	"Darasa",
	"Gonzales",
	"Hidalgo",
	"Janopol",
	"Janopol Oriental",
	"Laurel",
	"Luyos",
	"Mabini",
	"Malaking Pulo",
	"Maria Paz",
	"Maugat",
	"Montaña",
	"Natatas",
	"Pagaspas",
	"Pantay Bata",
	"Pantay Matanda",
	"Poblacion Barangay 1",
	"Poblacion Barangay 2",
	"Poblacion Barangay 3",
	"Poblacion Barangay 4",
	"Poblacion Barangay 5",
	"Poblacion Barangay 6",
	"Poblacion Barangay 7",
	"Sala",
	"Sambat",
	"San Jose",
	"Santol",
	"Santor",
	"Sulpoc",
	"Suplang",
	"Talaga",
	"Tinurik",
	"Trapiche",
	"Ulango",
	"Wawa",
] as const;

export const CITY_SUFFIX = "Tanauan City, Batangas";

/** The canonical stored form: "Brgy. Darasa, Tanauan City, Batangas". */
export function barangayLocation(barangay: string): string {
	return `Brgy. ${barangay}, ${CITY_SUFFIX}`;
}

export const BARANGAY_OPTIONS: { value: string; barangay: string }[] =
	TANAUAN_BARANGAYS.map((barangay) => ({
		value: barangayLocation(barangay),
		barangay,
	}));

/**
 * Fold accents and case so "Montaña" is reachable by typing "montana", and
 * "Poblacion Barangay 3" by typing "pob 3". Government staff type quickly and
 * without diacritics.
 */
export function normaliseForSearch(value: string): string {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.trim();
}

/**
 * Every whitespace-separated term must appear somewhere in the option, so
 * "pob 3" matches "Poblacion Barangay 3" and "alt south" matches
 * "Altura-South" — order-independent, which is how people actually search.
 */
export function matchesBarangay(option: string, query: string): boolean {
	const haystack = normaliseForSearch(option);
	const terms = normaliseForSearch(query).split(/\s+/).filter(Boolean);
	if (terms.length === 0) return true;
	return terms.every((term) => haystack.includes(term));
}
