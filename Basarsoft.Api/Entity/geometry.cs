using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json.Serialization;
// NTS tipini kendi adından ayırt etmek için alias veriyoruz
using NtsGeometry = NetTopologySuite.Geometries.Geometry;
using NetTopologySuite.IO;

namespace Basarsoft.Api.Entity
{
    public class Geometry
    {
        public int Id { get; set; }
        public string Name { get; set; } = "";
        public GeometryType Type { get; set; }

        // Point alt-türü (kategori). Sadece Point için anlamlıdır.
        public string? Category { get; set; }

        // DB'de PostGIS geometry olarak saklanacak alan
        [JsonIgnore]                  // <-- JSON'a yazma (500 hatasını keser)
        public NtsGeometry? Geom { get; set; }

        // (İsteğe bağlı / computed) – Sadece okumada WKT görmek için.
        // EF bunu tabloya map etmez, response'ta string olarak döner.
        [NotMapped]
        public string WKT => Geom is null
            ? ""
            : new WKTWriter { MaxCoordinatesPerLine = int.MaxValue }.Write(Geom);
    }
}
