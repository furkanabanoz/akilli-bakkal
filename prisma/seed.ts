
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL tanımlanmamış.");
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

type ProductUnit = "PIECE" | "KG" | "GRAM" | "LITER" | "METER";

type CategorySeed = {
  name: string;
  code: string;
  unit: ProductUnit;
  products: string[];
};

const categories: CategorySeed[] = [
  {
    name: "Süt ve Süt Ürünleri",
    code: "SUT",
    unit: "PIECE",
    products: [
      "Tam Yağlı Süt 1 L",
      "Yarım Yağlı Süt 1 L",
      "Laktozsuz Süt 1 L",
      "UHT Süt 200 ml",
      "Günlük Süt 1 L",
      "Çilekli Süt 200 ml",
      "Kakaolu Süt 200 ml",
      "Yoğurt 1 kg",
      "Yoğurt 2 kg",
      "Süzme Yoğurt 500 g",
      "Kaymaksız Yoğurt 1 kg",
      "Ayran 200 ml",
      "Ayran 1 L",
      "Kefir 1 L",
      "Meyveli Kefir",
      "Beyaz Peynir 500 g",
      "Tam Yağlı Beyaz Peynir 1 kg",
      "Kaşar Peyniri 400 g",
      "Tost Peyniri 500 g",
      "Dil Peyniri 200 g",
      "Lor Peyniri 500 g",
      "Labne 200 g",
      "Krem Peynir 200 g",
      "Tereyağı 250 g",
      "Tereyağı 500 g",
      "Margarin 250 g",
      "Krema 200 ml",
      "Sütlü Tatlı",
      "Puding",
      "Meyveli Yoğurt",
    ],
  },
  {
    name: "İçecekler",
    code: "ICE",
    unit: "PIECE",
    products: [
      "Kola 330 ml",
      "Kola 1 L",
      "Kola 1.5 L",
      "Şekersiz Kola 330 ml",
      "Portakallı Gazoz 1 L",
      "Limonlu Gazoz 1 L",
      "Meyveli Soda 200 ml",
      "Soğuk Çay Şeftali 330 ml",
      "Soğuk Çay Limon 330 ml",
      "Soğuk Çay 1 L",
      "Portakal Suyu 1 L",
      "Elma Suyu 1 L",
      "Vişne Suyu 1 L",
      "Karışık Meyve Suyu 1 L",
      "Şeftali Nektarı 1 L",
      "Limonata 1 L",
      "Enerji İçeceği 250 ml",
      "Türk Kahvesi Soğuk İçecek",
      "Soğuk Kahve 250 ml",
      "Hazır Kahve İçeceği",
      "Meyveli İçecek 200 ml",
      "Proteinli İçecek",
      "Şalgam Suyu 1 L",
      "Boza 1 L",
      "Kombucha",
    ],
  },
  {
    name: "Su ve Maden Suyu",
    code: "SUD",
    unit: "PIECE",
    products: [
      "İçme Suyu 330 ml",
      "İçme Suyu 500 ml",
      "İçme Suyu 1 L",
      "İçme Suyu 1.5 L",
      "İçme Suyu 5 L",
      "İçme Suyu 10 L",
      "Doğal Kaynak Suyu 500 ml",
      "Doğal Kaynak Suyu 1.5 L",
      "Cam Şişe Su 750 ml",
      "Sade Maden Suyu 200 ml",
      "Sade Maden Suyu 6'lı",
      "Limonlu Maden Suyu",
      "Elmalı Maden Suyu",
      "Mandarinli Maden Suyu",
      "Çilekli Maden Suyu",
      "Meyveli Soda",
      "Tonik 200 ml",
      "Sporcu İçeceği",
      "Elektrolit İçeceği",
      "Gazlı Su",
    ],
  },
  {
    name: "Atıştırmalıklar",
    code: "ATS",
    unit: "PIECE",
    products: [
      "Patates Cipsi Sade",
      "Patates Cipsi Baharatlı",
      "Patates Cipsi Peynirli",
      "Mısır Cipsi",
      "Tortilla Cips",
      "Patlamış Mısır",
      "Tuzlu Çubuk Kraker",
      "Susamlı Çubuk Kraker",
      "Tuzlu Kraker",
      "Peynirli Kraker",
      "Karışık Kuruyemiş",
      "Kavrulmuş Fındık",
      "Kavrulmuş Fıstık",
      "Badem",
      "Kaju",
      "Ceviz İçi",
      "Ay Çekirdeği",
      "Kabak Çekirdeği",
      "Leblebi",
      "Kuru Üzüm",
      "Kuru Kayısı",
      "Kuru İncir",
      "Meyve Barı",
      "Granola Bar",
      "Mısır Patlağı",
    ],
  },
  {
    name: "Çikolata ve Şekerleme",
    code: "COK",
    unit: "PIECE",
    products: [
      "Sütlü Çikolata",
      "Bitter Çikolata",
      "Beyaz Çikolata",
      "Fındıklı Çikolata",
      "Fıstıklı Çikolata",
      "Çikolata Kaplı Gofret",
      "Gofret",
      "Karamelli Gofret",
      "Çikolata Bar",
      "Wafer Çikolata",
      "Çikolatalı Draje",
      "Jelibon",
      "Yumuşak Şeker",
      "Sakız",
      "Naneli Şeker",
      "Meyveli Şeker",
      "Lolipop",
      "Karamel Şeker",
      "Akide Şekeri",
      "Marshmallow",
      "Lokum",
      "Helva",
      "Sütlü Karamel",
      "Fındık Kreması",
      "Çikolata Kreması",
    ],
  },
  {
    name: "Bisküvi ve Kraker",
    code: "BIS",
    unit: "PIECE",
    products: [
      "Petibör Bisküvi",
      "Kakaolu Bisküvi",
      "Sütlü Bisküvi",
      "Yulaflı Bisküvi",
      "Kepekli Bisküvi",
      "Kremalı Bisküvi",
      "Çikolatalı Bisküvi",
      "Sandviç Bisküvi",
      "Tuzlu Bisküvi",
      "Bebek Bisküvisi",
      "Pötibör Kakaolu",
      "Finger Bisküvi",
      "Kedi Dili Bisküvi",
      "Kurabiye",
      "Tahinli Kurabiye",
      "Un Kurabiyesi",
      "Kakaolu Kurabiye",
      "Tuzlu Kraker",
      "Peynirli Kraker",
      "Galeta",
    ],
  },
  {
    name: "Temel Gıda",
    code: "TEM",
    unit: "PIECE",
    products: [
      "Toz Şeker 1 kg",
      "Küp Şeker 1 kg",
      "Un 1 kg",
      "Un 5 kg",
      "Mısır Unu 1 kg",
      "İrmik 500 g",
      "Pirinç 1 kg",
      "Baldo Pirinç 1 kg",
      "Bulgur 1 kg",
      "Pilavlık Bulgur 1 kg",
      "Makarna 500 g",
      "Spagetti 500 g",
      "Burgu Makarna 500 g",
      "Fiyonk Makarna 500 g",
      "Arpa Şehriye 500 g",
      "Tel Şehriye 500 g",
      "Erişte 500 g",
      "Kuskus 500 g",
      "Galeta Unu 500 g",
      "Nişasta 250 g",
      "Kabartma Tozu",
      "Vanilin",
      "Kuru Maya",
      "Tuz 750 g",
      "Pudra Şekeri",
    ],
  },
  {
    name: "Bakliyat ve Tahıllar",
    code: "BAK",
    unit: "PIECE",
    products: [
      "Kırmızı Mercimek 1 kg",
      "Yeşil Mercimek 1 kg",
      "Nohut 1 kg",
      "Kuru Fasulye 1 kg",
      "Barbunya 1 kg",
      "Maş Fasulyesi 1 kg",
      "Börülce 1 kg",
      "Kuru Bezelye 1 kg",
      "Aşurelik Buğday 1 kg",
      "Yarma 1 kg",
      "Kinoa 500 g",
      "Chia Tohumu 250 g",
      "Yulaf Ezmesi 500 g",
      "Mısır İrmiği 500 g",
      "Karabuğday 500 g",
      "Kırık Pirinç 1 kg",
      "Kuru Bakla 1 kg",
      "Kırmızı Fasulye 1 kg",
      "Haşlanmış Nohut Konserve",
      "Haşlanmış Fasulye Konserve",
    ],
  },
  {
    name: "Yağlar ve Soslar",
    code: "YAG",
    unit: "PIECE",
    products: [
      "Ayçiçek Yağı 1 L",
      "Ayçiçek Yağı 2 L",
      "Zeytinyağı 500 ml",
      "Zeytinyağı 1 L",
      "Mısır Yağı 1 L",
      "Kanola Yağı 1 L",
      "Riviera Zeytinyağı 1 L",
      "Domates Salçası 830 g",
      "Biber Salçası 650 g",
      "Ketçap 500 g",
      "Mayonez 500 g",
      "Hardal 250 g",
      "Acı Sos 250 ml",
      "Soya Sosu 150 ml",
      "Nar Ekşisi 250 ml",
      "Sirke 1 L",
      "Elma Sirkesi 500 ml",
      "Limon Suyu 500 ml",
      "Barbekü Sosu",
      "Pesto Sos",
      "Salata Sosu",
      "Acı Biber Salçası",
      "Domates Püresi",
      "Pişirme Sosu",
      "Sarımsak Sosu",
    ],
  },
  {
    name: "Kahvaltılıklar",
    code: "KAH",
    unit: "PIECE",
    products: [
      "Çiçek Balı 450 g",
      "Süzme Bal 350 g",
      "Çam Balı 450 g",
      "Çilek Reçeli 380 g",
      "Vişne Reçeli 380 g",
      "Kayısı Reçeli 380 g",
      "Portakal Reçeli 380 g",
      "Tahin 500 g",
      "Pekmez 400 g",
      "Tahin Pekmez 400 g",
      "Fıstık Ezmesi",
      "Fındık Ezmesi",
      "Çikolatalı Fındık Kreması",
      "Siyah Zeytin 500 g",
      "Yeşil Zeytin 500 g",
      "Çizik Zeytin 500 g",
      "Zeytin Ezmesi",
      "Sürülebilir Peynir",
      "Kahvaltılık Sos",
      "Menemenlik Sos",
    ],
  },
  {
    name: "Ekmek ve Unlu Mamuller",
    code: "EKM",
    unit: "PIECE",
    products: [
      "Beyaz Ekmek",
      "Tam Buğday Ekmeği",
      "Çavdar Ekmeği",
      "Kepekli Ekmek",
      "Tost Ekmeği",
      "Hamburger Ekmeği",
      "Sandviç Ekmeği",
      "Lavaş",
      "Tortilla",
      "Pide",
      "Bazlama",
      "Simit",
      "Poğaça",
      "Açma",
      "Sade Kruvasan",
      "Çikolatalı Kruvasan",
      "Kek",
      "Muffin",
      "Paketli Ekmek",
      "Galeta",
    ],
  },
  {
    name: "Meyve ve Sebze",
    code: "MEY",
    unit: "KG",
    products: [
      "Elma",
      "Armut",
      "Muz",
      "Portakal",
      "Mandalina",
      "Limon",
      "Greyfurt",
      "Nar",
      "Kivi",
      "Çilek",
      "Üzüm",
      "Karpuz",
      "Kavun",
      "Şeftali",
      "Nektarin",
      "Erik",
      "Kiraz",
      "Vişne",
      "Ananas",
      "Avokado",
      "Domates",
      "Salatalık",
      "Patates",
      "Soğan",
      "Kuru Soğan",
      "Sarımsak",
      "Havuç",
      "Patlıcan",
      "Kabak",
      "Biber",
      "Kapya Biber",
      "Sivri Biber",
      "Dolmalık Biber",
      "Marul",
      "Iceberg Marul",
      "Maydanoz",
      "Dereotu",
      "Nane",
      "Roka",
      "Ispanak",
      "Karnabahar",
      "Brokoli",
      "Lahana",
      "Mantar",
      "Taze Fasulye",
      "Bezelye",
      "Pırasa",
      "Kereviz",
      "Turp",
      "Taze Soğan",
    ],
  },
  {
    name: "Et ve Şarküteri",
    code: "ET",
    unit: "KG",
    products: [
      "Dana Kıyma",
      "Dana Kuşbaşı",
      "Dana Kuşbaşı Yağsız",
      "Dana Sote",
      "Dana Antrikot",
      "Dana Bonfile",
      "Dana Pirzola",
      "Kuzu Kuşbaşı",
      "Kuzu Pirzola",
      "Tavuk Göğüs",
      "Tavuk But",
      "Tavuk Kanat",
      "Tavuk Pirzola",
      "Hindi Göğüs",
      "Hindi Füme",
      "Dana Sucuk",
      "Parmak Sucuk",
      "Dana Salam",
      "Hindi Salam",
      "Dana Sosis",
      "Tavuk Sosis",
      "Dana Pastırma",
      "Kavurma",
      "Jambon",
      "Köfte",
    ],
  },
  {
    name: "Dondurulmuş Gıdalar",
    code: "DON",
    unit: "PIECE",
    products: [
      "Dondurulmuş Bezelye",
      "Dondurulmuş Mısır",
      "Dondurulmuş Ispanak",
      "Dondurulmuş Bamya",
      "Dondurulmuş Karışık Sebze",
      "Dondurulmuş Patates",
      "Dondurulmuş Börek",
      "Dondurulmuş Mantı",
      "Dondurulmuş Pizza",
      "Dondurulmuş Hamburger",
      "Dondurulmuş Nugget",
      "Dondurulmuş Tavuk Şinitzel",
      "Dondurulmuş Balık Fileto",
      "Dondurulmuş Karides",
      "Dondurulmuş Kalamar",
      "Dondurma Vanilyalı",
      "Dondurma Çikolatalı",
      "Dondurma Meyveli",
      "Dondurma Külah",
      "Buz Paketi",
    ],
  },
  {
    name: "Temizlik Ürünleri",
    code: "TEMIZ",
    unit: "PIECE",
    products: [
      "Çamaşır Deterjanı Toz",
      "Çamaşır Deterjanı Sıvı",
      "Yumuşatıcı",
      "Çamaşır Suyu",
      "Leke Çıkarıcı",
      "Bulaşık Deterjanı",
      "Bulaşık Makinesi Tableti",
      "Bulaşık Makinesi Parlatıcısı",
      "Bulaşık Makinesi Tuzu",
      "Yüzey Temizleyici",
      "Cam Temizleyici",
      "Banyo Temizleyici",
      "Tuvalet Temizleyici",
      "Yağ Çözücü",
      "Kireç Çözücü",
      "Fırın Temizleyici",
      "Halı Şampuanı",
      "Ahşap Temizleyici",
      "Mikrofiber Bez",
      "Bulaşık Süngeri",
      "Temizlik Eldiveni",
      "Çöp Torbası",
      "Kağıt Havlu",
      "Tuvalet Kağıdı",
      "Islak Mendil Temizlik",
    ],
  },
  {
    name: "Kişisel Bakım",
    code: "BAKIM",
    unit: "PIECE",
    products: [
      "Şampuan",
      "Saç Kremi",
      "Duş Jeli",
      "Katı Sabun",
      "Sıvı Sabun",
      "Diş Macunu",
      "Diş Fırçası",
      "Ağız Bakım Suyu",
      "Diş İpi",
      "Deodorant",
      "Roll-on",
      "Tıraş Köpüğü",
      "Tıraş Bıçağı",
      "Tıraş Sonrası Losyon",
      "El Kremi",
      "Vücut Losyonu",
      "Güneş Kremi",
      "Pamuk",
      "Kulak Çubuğu",
      "Makyaj Pamuğu",
      "Hijyenik Ped",
      "Günlük Ped",
      "Islak Mendil",
      "Kağıt Mendil",
      "Kolonya",
    ],
  },
  {
    name: "Bebek Ürünleri",
    code: "BEB",
    unit: "PIECE",
    products: [
      "Bebek Bezi Yenidoğan",
      "Bebek Bezi Mini",
      "Bebek Bezi Midi",
      "Bebek Bezi Maxi",
      "Bebek Bezi Junior",
      "Bebek Islak Mendil",
      "Bebek Şampuanı",
      "Bebek Sabunu",
      "Bebek Losyonu",
      "Pişik Kremi",
      "Bebek Yağı",
      "Bebek Pudrası",
      "Bebek Bisküvisi",
      "Devam Sütü",
      "Bebek Maması",
      "Bebek Kavanoz Maması",
      "Bebek Meyve Püresi",
      "Biberon",
      "Emzik",
      "Bebek Bakım Örtüsü",
    ],
  },
  {
    name: "Ev ve Mutfak İhtiyaçları",
    code: "EV",
    unit: "PIECE",
    products: [
      "Alüminyum Folyo",
      "Streç Film",
      "Pişirme Kağıdı",
      "Kilitli Poşet",
      "Buzdolabı Poşeti",
      "Çöp Poşeti",
      "Kağıt Peçete",
      "Kağıt Havlu",
      "Tuvalet Kağıdı",
      "Karton Bardak",
      "Plastik Bardak",
      "Plastik Tabak",
      "Çatal Kaşık Seti",
      "Kürdan",
      "Kibrit",
      "Çakmak",
      "Pil AA",
      "Pil AAA",
      "Ampul LED",
      "Bulaşık Fırçası",
    ],
  },
  {
    name: "Kırtasiye",
    code: "KIR",
    unit: "PIECE",
    products: [
      "Tükenmez Kalem",
      "Kurşun Kalem",
      "Silgi",
      "Kalemtıraş",
      "Defter Kareli",
      "Defter Çizgili",
      "A4 Kağıt",
      "Yapıştırıcı",
      "Makas",
      "Cetvel",
      "Keçeli Kalem",
      "Boya Kalemi",
      "Pastel Boya",
      "Dosya",
      "Poşet Dosya",
      "Not Kağıdı",
      "Yapışkan Not",
      "Zımba",
      "Ataş",
      "Bant",
    ],
  },
  {
    name: "Evcil Hayvan Ürünleri",
    code: "HAY",
    unit: "PIECE",
    products: [
      "Kedi Maması Kuru",
      "Kedi Maması Yaş",
      "Yavru Kedi Maması",
      "Kısır Kedi Maması",
      "Kedi Ödül Maması",
      "Kedi Kumu",
      "Kedi Konservesi",
      "Köpek Maması Kuru",
      "Köpek Maması Yaş",
      "Yavru Köpek Maması",
      "Köpek Ödül Maması",
      "Köpek Konservesi",
      "Kuş Yemi",
      "Muhabbet Kuşu Yemi",
      "Balık Yemi",
      "Kemirgen Yemi",
      "Kedi Oyuncağı",
      "Köpek Oyuncağı",
      "Kedi Şampuanı",
      "Köpek Şampuanı",
    ],
  },
];

async function main() {
  console.log("Market ürün kataloğu hazırlanıyor...");

  // Aktif OWNER kullanıcısının mağazasını bul.
  const owner = await prisma.user.findFirst({
    where: {
      role: "OWNER",
      active: true,
    },
    orderBy: {
      createdAt: "asc",
    },
    select: {
      storeId: true,
    },
  });

  if (!owner) {
    throw new Error(
      "Aktif OWNER kullanıcısı bulunamadı. Önce mağaza sahibi oluşturmalısın.",
    );
  }

  const store = await prisma.store.findUnique({
    where: {
      id: owner.storeId,
    },
  });

  if (!store) {
    throw new Error("OWNER kullanıcısının mağazası bulunamadı.");
  }

  console.log(`Mağaza: ${store.name}`);

  let createdCategories = 0;
  let createdProducts = 0;
  let existingProducts = 0;
  let createdBarcodes = 0;
  let skippedBarcodes = 0;
  let createdInventories = 0;

  await prisma.$transaction(
    async (tx) => {
      for (const categoryData of categories) {
        // Kategoriyi bul veya oluştur.
        let category = await tx.category.findUnique({
          where: {
            storeId_name: {
              storeId: store.id,
              name: categoryData.name,
            },
          },
        });

        if (!category) {
          category = await tx.category.create({
            data: {
              name: categoryData.name,
              storeId: store.id,
            },
          });

          createdCategories++;
        }

        for (
          let index = 0;
          index < categoryData.products.length;
          index++
        ) {
          const productName = categoryData.products[index];

          // Aynı mağazada aynı isimli ürünü tekrar oluşturma.
          let product = await tx.product.findFirst({
            where: {
              storeId: store.id,
              name: productName,
            },
          });

          const isNewProduct = !product;

          if (!product) {
            product = await tx.product.create({
              data: {
                name: productName,
                storeId: store.id,
                categoryId: category.id,
                unit: categoryData.unit,

                // Bunlar gerçek fiyat değil, başlangıç değeridir.
                purchasePrice: "0.00",
                salePrice: "0.00",
                vatRate: "0.00",
                minStock: "0.000",
                active: true,
              },
            });

            createdProducts++;
          } else {
            existingProducts++;
          }

          // Her ürün için benzersiz dahili barkod.
          // Bunlar gerçek EAN/GTIN barkodları değildir.
          const internalBarcode =
            `INT-${categoryData.code}-${String(index + 1).padStart(3, "0")}`;

          const barcodeExists = await tx.productBarcode.findUnique({
            where: {
              storeId_barcode: {
                storeId: store.id,
                barcode: internalBarcode,
              },
            },
          });

          if (!barcodeExists) {
            await tx.productBarcode.create({
              data: {
                barcode: internalBarcode,
                productId: product.id,
                storeId: store.id,
              },
            });

            createdBarcodes++;
          } else if (barcodeExists.productId !== product.id) {
            skippedBarcodes++;
          }

          // Ürünün stok kaydı yoksa sıfır stokla oluştur.
          const inventory = await tx.inventory.findUnique({
            where: {
              productId: product.id,
            },
          });

          if (!inventory) {
            await tx.inventory.create({
              data: {
                productId: product.id,
                storeId: store.id,
                quantity: "0.000",
              },
            });

            // İlk stok hareketi.
            await tx.stockMovement.create({
              data: {
                productId: product.id,
                storeId: store.id,
                type: "INITIAL",
                quantityChange: "0.000",
                note: "Ürün kataloğu oluşturulurken açılan başlangıç stok kaydı.",
              },
            });

            createdInventories++;
          }
        }
      }
    },
    {
      maxWait: 10000,
      timeout: 120000,
    },
  );

  console.log("");
  console.log("========== SEED SONUCU ==========");
  console.log(`Mağaza: ${store.name}`);
  console.log(`Kategori: ${categories.length}`);
  console.log(`Yeni kategori: ${createdCategories}`);
  console.log(`Yeni ürün: ${createdProducts}`);
  console.log(`Zaten mevcut ürün: ${existingProducts}`);
  console.log(`Yeni dahili barkod: ${createdBarcodes}`);
  console.log(`Barkod çakışması: ${skippedBarcodes}`);
  console.log(`Yeni stok kaydı: ${createdInventories}`);
  console.log("=================================");
  console.log("Market kataloğu başarıyla hazırlandı.");
}

main()
  .catch((error) => {
    console.error("Seed işlemi başarısız:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
