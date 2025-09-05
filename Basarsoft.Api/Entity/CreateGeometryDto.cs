using System.ComponentModel.DataAnnotations;

namespace Basarsoft.Api.Entity
{
    public class CreateGeometryDto
    {
        [Required(ErrorMessage = "Name is required.")]
        [MaxLength(50, ErrorMessage = "Name cannot be longer than 50 characters.")]
        public string Name { get; set; } = "";

        [Required(ErrorMessage = "WKT is required.")]
        public string WKT { get; set; } = "";

        // Point için opsiyonel kategori
        [MaxLength(40, ErrorMessage = "Category cannot be longer than 40 characters.")]
        public string? Category { get; set; }
    }
}