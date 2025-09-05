using System.ComponentModel.DataAnnotations;

namespace Basarsoft.Api.Entity
{
    public class UpdateGeometryDto
    {
        [Required(ErrorMessage = "Name is required.")]
        [MaxLength(50, ErrorMessage = "Name cannot be longer than 50 characters.")]
        public string Name { get; set; } = "";

        [Required(ErrorMessage = "WKT is required.")]
        public string WKT { get; set; } = "";

        [MaxLength(40, ErrorMessage = "Category cannot be longer than 40 characters.")]
        public string? Category { get; set; }
    }
}